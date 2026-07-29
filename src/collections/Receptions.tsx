import React from 'react';
import { CollectionConfig } from 'payload/types';
import ItemsHeader from '../components/ItemsHeader';
import PrintReceptionButton from '../components/PrintReceptionButton';
import { crudAccess } from '../access';
import {
  inventoryIntegrityFields,
  claimInventoryProcessing,
  releaseInventoryProcessing,
  claimInventoryReversal,
  releaseInventoryReversal,
  restoreStatusRaw,
  assertDocumentLifecycle,
  assertDeletableInventoryDoc,
  relId,
  reglaNegocio,
  envolver,
} from './inventory-doc-integrity';

// Aplica el delta de cantidades recibidas sobre las OC vinculadas (+1 recepción, -1 anulación).
// Recalcula receivedQuantity/pendingQuantity por ítem y el status general de la OC.
async function applyReceivedDeltaToPurchaseOrders(req: any, poUpdates: Record<string, Record<string, number>>, sign: 1 | -1, reason: string) {
  for (const poId of Object.keys(poUpdates)) {
    const poDoc = await req.payload.findByID({ collection: 'purchase-orders', id: poId, depth: 0 });
    if (!poDoc || !poDoc.items) continue;

    const newItems = poDoc.items.map((poItem: any) => {
      const pId = relId(poItem.product);
      const deltaQty = (poUpdates[poId][pId] || 0) * sign;

      const rcv = Math.max(0, (Number(poItem.receivedQuantity) || 0) + deltaQty);
      const pend = Math.max(0, (Number(poItem.quantity) || 0) - rcv);

      return { ...poItem, receivedQuantity: rcv, pendingQuantity: pend };
    });

    // Computar nuevo status general de la PO
    const totalPending = newItems.reduce((acc: number, item: any) => acc + (Number(item.pendingQuantity) || 0), 0);
    const totalOriginal = newItems.reduce((acc: number, item: any) => acc + (Number(item.quantity) || 0), 0);

    let currentStatus = poDoc.status;
    if (totalPending <= 0) {
      currentStatus = 'completed';
    } else if (totalPending < totalOriginal) {
      currentStatus = 'partial';
    } else if (sign === -1) {
      // Anulación que devolvió todo a pendiente: la OC vuelve a estar en espera de mercancía.
      currentStatus = 'sent';
    }

    await req.payload.update({
      collection: 'purchase-orders',
      id: poId,
      overrideAccess: true,
      data: {
        items: newItems,
        status: currentStatus,
        reasonForChange: reason,
      }
    });
  }
}

// El vínculo real con la OC vive en CADA ÍTEM (`sourcePurchaseOrder`): de ahí salen el
// límite de sobre-recepción (F2-01), el chequeo de pertenencia (F2-06) y el descuento de
// la OC (buildPoUpdates). La vista de recepción lo rellena, pero un POST directo a
// /api/receptions puede traer solo el `purchaseOrder` del documento — y entonces los tres
// se saltaban en silencio: stock cargado, OC intacta y recepciones ilimitadas contra la
// misma orden con solo cambiar el receptionNumber. Se resuelve acá, antes de los guards.
async function normalizeItemPurchaseOrders(data: any, originalDoc: any, req: any) {
  const raw = data.purchaseOrder ?? originalDoc?.purchaseOrder;
  const docPoIds: string[] = (Array.isArray(raw) ? raw : [raw]).map(relId).filter(Boolean);
  if (!docPoIds.length) return;

  const cache = new Map<string, any>();
  const loadPo = async (poId: string) => {
    if (!cache.has(poId)) {
      cache.set(poId, await req.payload.findByID({ collection: 'purchase-orders', id: poId, depth: 0 }).catch(() => null));
    }
    return cache.get(poId);
  };

  for (const item of data.items) {
    if (relId(item.sourcePurchaseOrder)) continue; // ya viene explícito (vista o update)
    const productId = relId(item.product);
    if (!productId) continue;

    const candidatas: string[] = [];
    for (const poId of docPoIds) {
      const po = await loadPo(poId);
      if ((po?.items || []).some((i: any) => relId(i.product) === productId)) candidatas.push(poId);
    }

    if (candidatas.length === 1) {
      item.sourcePurchaseOrder = candidatas[0];
      continue;
    }

    // Nombrar el producto, no su id: con el id el operador no distingue si se equivocó
    // de artículo o de orden, y reintenta a ciegas. Solo se consulta al fallar.
    const prod = await req.payload.findByID({ collection: 'productos', id: productId, depth: 0 }).catch(() => null);
    const nombre = prod?.title ? `"${prod.title}"` : `${productId}`;

    if (candidatas.length === 0) {
      const ocs = (await Promise.all(docPoIds.map(async (id) => (await loadPo(id))?.poNumber || id))).join(', ');
      throw reglaNegocio(`El producto ${nombre} no pertenece a ninguna de las Órdenes de Compra del documento (${ocs}) (F2-06).`);
    }
    // Varias OC del documento piden el mismo producto: no se puede adivinar a cuál
    // imputar lo recibido. Que el cliente lo diga en vez de imputarlo al azar.
    throw reglaNegocio(`El producto ${nombre} aparece en más de una Orden de Compra del documento; indique "sourcePurchaseOrder" en el ítem.`);
  }
}

// Agrupa las cantidades recibidas por OC → producto (estructura que consume el delta).
function buildPoUpdates(items: any[]): Record<string, Record<string, number>> {
  const poUpdates: Record<string, Record<string, number>> = {};
  for (const item of items || []) {
    const qty = Number(item.quantityReceived) || 0;
    if (qty <= 0) continue;
    const poId = relId(item.sourcePurchaseOrder);
    const productId = relId(item.product);
    if (poId && productId) {
      if (!poUpdates[poId]) poUpdates[poId] = {};
      poUpdates[poId][productId] = (poUpdates[poId][productId] || 0) + qty;
    }
  }
  return poUpdates;
}

const Receptions: CollectionConfig = {
  slug: 'receptions',
  labels: {
    singular: 'Recepcion de compra',
    plural: 'Recepcion de compra',
  },
  admin: {
    useAsTitle: 'receptionNumber',
    defaultColumns: ['receptionNumber', 'purchaseOrder', 'date', 'status'],
  },
  access: crudAccess('purchasing'),
  hooks: {
    beforeChange: [
      async ({ data, req, operation, originalDoc }) => {
        // F2-02 generalizado: ciclo de vida del documento. Nunca completed→draft
        // (el toggle re-disparaba el cargo completo), cancelado congelado, ítems
        // intocables tras aplicar inventario.
        assertDocumentLifecycle({
          data,
          originalDoc,
          operation,
          serializeItem: (i: any) => `${relId(i.product)}-${i.quantityReceived}`,
        });

        // GUARD DE ANULACIÓN: al pasar completed→cancelled, validar que la mercancía
        // siga en RECEPTION (su lote) ANTES de que Payload commitee. Si ya pasó a Sala
        // por una compra facturada, el reverso fallaría a mitad y dejaría el documento
        // atascado; bloquearlo aquí da un error limpio y no toca inventario.
        if (operation === 'update' && originalDoc?.status === 'completed' && data.status === 'cancelled' && Array.isArray(originalDoc.items)) {
          const lotsModel = (req.payload as any).collections['inventory-lots'].Model;
          for (const item of originalDoc.items) {
            const qty = Number(item.quantityReceived) || 0;
            if (qty <= 0) continue;
            const productId = relId(item.product);
            if (!productId || !item.lotNumber) continue;
            const lot = await lotsModel.findOne({ product: productId, lotNumber: item.lotNumber, warehouse: 'RECEPTION' });
            const available = Number(lot?.quantity) || 0;
            if (available < qty) {
              throw reglaNegocio(`No se puede anular la recepción: la mercancía del lote "${item.lotNumber}" ya no está en Recepción (disponible ${available}, se requieren ${qty}). Probablemente ya fue facturada a Sala; anule primero la compra asociada.`);
            }
          }
        }

        if (data.items && Array.isArray(data.items)) {
          // Debe ir ANTES del loop de validación: los guards F2-01/F2-06 y el descuento
          // de la OC leen item.sourcePurchaseOrder, y por API puede llegar vacío.
          await normalizeItemPurchaseOrders(data, originalDoc, req);

          for (const item of data.items) {
            const qty = Number(item.quantityReceived) || 0;
            const price = Number(item.price) || 0;

            if (qty <= 0) {
               throw reglaNegocio('La cantidad recibida debe ser mayor a 0 (F2-03).');
            }
            if (price <= 0) {
               throw reglaNegocio('El costo/precio de la factura debe ser mayor a 0 (F2-05).');
            }

            const productId = typeof item.product === 'object' ? item.product.id : item.product;
            const poId = typeof item.sourcePurchaseOrder === 'object' ? item.sourcePurchaseOrder.id : item.sourcePurchaseOrder;

            if (productId) {
               // F2-04: Chequeo de decimales
               const prodDoc = await req.payload.findByID({ collection: 'productos', id: productId, depth: 0 }).catch(() => null);
               if (prodDoc && !prodDoc.allowDecimals && !Number.isInteger(qty)) {
                  throw reglaNegocio(`El producto "${prodDoc.title || productId}" no permite cantidades con decimales.`);
               }

               // F2-06 y F2-01: Control cruzado con la OC
               if (poId) {
                 const poDoc = await req.payload.findByID({ collection: 'purchase-orders', id: poId, depth: 0 }).catch(() => null);
                 if (!poDoc) throw reglaNegocio(`Orden de Compra ${poId} no encontrada.`);

                 const poItem = (poDoc.items || []).find((i: any) => {
                    const pId = typeof i.product === 'object' ? i.product.id : i.product;
                    return pId === productId;
                 });

                 if (!poItem) {
                    const ref = prodDoc?.title ? `"${prodDoc.title}"` : productId;
                    throw reglaNegocio(`El producto ${ref} no pertenece a la Orden de Compra ${poDoc.poNumber || poId} (F2-06).`);
                 }

                 // Si estamos completando, verificamos si no excedemos la OC
                 if (data.status === 'completed' && originalDoc?.status !== 'completed') {
                    const alreadyReceived = Number(poItem.receivedQuantity) || 0;
                    const requested = Number(poItem.quantity) || 0;
                    if (alreadyReceived + qty > requested) {
                       const ref = prodDoc?.title ? `"${prodDoc.title}"` : productId;
                       throw reglaNegocio(`Límite de O.C. alcanzado en ${ref}: ya se recibieron ${alreadyReceived} de ${requested} pedidas en la ${poDoc.poNumber || poId}, quedan ${Math.max(0, requested - alreadyReceived)} por recibir y se intentó cargar ${qty} (F2-01).`);
                    }
                 }
               }
            }
          }
        }
        return data;
      }
    ],
    afterChange: [
      async ({ doc, previousDoc, req }) => {
        const isNowCompleted = doc.status === 'completed';
        const wasCompleted = previousDoc?.status === 'completed';
        const userRef = req.user ? { relationTo: req.user.collection, value: req.user.id } : undefined;

        if (isNowCompleted && !wasCompleted && doc.items) {
          // Lock atómico: una recepción aplica inventario exactamente una vez.
          const claimed = await claimInventoryProcessing(req, 'receptions', doc.id);
          if (!claimed) {
            console.warn(`[Receptions] Recepción ${doc.receptionNumber} ya aplicó inventario. Se omite re-proceso.`);
            return;
          }

          console.log(`[Receptions] Procesando Recepción ${doc.receptionNumber}...`);
          // Compensación best-effort: si algo falla a mitad (movimiento N o el descuento
          // de la OC), se revierte lo aplicado, se libera el lock y la recepción vuelve
          // a 'draft'. Antes el error de la OC se tragaba: stock cargado con OC intacta
          // = re-recepción posible (doble entrada).
          const compensations: Array<{ product: any; quantity: number; lotNumber?: string }> = [];
          try {
            for (const item of doc.items) {
              const qty = Number(item.quantityReceived) || 0;
              if (qty <= 0) continue;
              const productId = relId(item.product);
              if (!productId) continue;

              await req.payload.create({
                collection: 'inventory-movements',
                overrideAccess: true, // Crucial: Permite que el sistema escriba en el Kardex aunque el usuario tenga bloqueado el acceso manual
                req,
                data: {
                  product: productId,
                  type: 'in',
                  concept: 'reception',
                  warehouse: 'RECEPTION',
                  quantity: qty,
                  referenceDocument: `Recepcion: ${doc.receptionNumber}`,
                  lotNumber: item.lotNumber,
                  expiryDate: item.expiryDate,
                  user: userRef
                }
              });
              compensations.push({ product: productId, quantity: qty, lotNumber: item.lotNumber });
            }

            // ===== ACTUALIZAR ÓRDENES DE COMPRA (Restar Pendientes) =====
            await applyReceivedDeltaToPurchaseOrders(
              req,
              buildPoUpdates(doc.items),
              1,
              `Sistema: Descuento Automático por Cierre de Recepción ${doc.receptionNumber}`
            );
          } catch (fatalErr: any) {
            console.error(`[Receptions] CRÍTICO: Fallo aplicando la recepción ${doc.receptionNumber}. Compensando...`, fatalErr);
            const lotsModel = (req.payload as any).collections['inventory-lots'].Model;
            for (const comp of compensations.reverse()) {
              try {
                // Descargar del lote exacto que creó la entrada (si lo hubo).
                let lotId: any = undefined;
                if (comp.lotNumber) {
                  const lotDoc = await lotsModel.findOne({ product: comp.product, lotNumber: comp.lotNumber, warehouse: 'RECEPTION' });
                  lotId = lotDoc?._id?.toString();
                }
                await req.payload.create({
                  collection: 'inventory-movements',
                  overrideAccess: true,
                  req,
                  data: {
                    product: comp.product,
                    type: 'out',
                    concept: 'cancellation',
                    warehouse: 'RECEPTION',
                    quantity: comp.quantity,
                    lot: lotId,
                    referenceDocument: `Reverso Recepcion (fallo): ${doc.receptionNumber}`,
                    user: userRef,
                    notes: `Compensación automática por fallo al procesar la recepción ${doc.receptionNumber}.`,
                  }
                });
              } catch (compErr) {
                console.error('[Receptions] No se pudo compensar un movimiento:', compErr);
              }
            }
            await releaseInventoryProcessing(req, 'receptions', doc.id);
            try {
              await (req.payload as any).collections['receptions'].Model.updateOne(
                { _id: doc.id },
                { $set: { status: 'draft' } }
              );
              console.error(`[Receptions] Recepción ${doc.receptionNumber} devuelta a 'draft' tras fallo.`);
            } catch (revertErr) {
              console.error(`[Receptions] No se pudo devolver la recepción ${doc.receptionNumber} a 'draft':`, revertErr);
            }
            throw fatalErr;
          }
        }

        // ANULACIÓN: completed → cancelled revierte stock y restaura pendientes de las OC.
        if (doc.status === 'cancelled' && previousDoc?.status === 'completed' && doc.items) {
          const claimed = await claimInventoryReversal(req, 'receptions', doc.id);
          if (!claimed) {
            console.warn(`[Receptions] Recepción ${doc.receptionNumber} ya fue revertida. Se omite.`);
            return;
          }
          try {
            const lotsModel = (req.payload as any).collections['inventory-lots'].Model;
            for (const item of doc.items) {
              const qty = Number(item.quantityReceived) || 0;
              if (qty <= 0) continue;
              const productId = relId(item.product);
              if (!productId) continue;

              // Descargar del lote exacto que ingresó esta recepción (si lo hubo).
              // Si la mercancía ya pasó a Sala (compra facturada), el guard atómico de
              // RECEPTION lanza "Stock insuficiente" y la anulación se bloquea: correcto.
              let lotId: any = undefined;
              if (item.lotNumber) {
                const lotDoc = await lotsModel.findOne({ product: productId, lotNumber: item.lotNumber, warehouse: 'RECEPTION' });
                lotId = lotDoc?._id?.toString();
              }
              await req.payload.create({
                collection: 'inventory-movements',
                overrideAccess: true,
                req,
                data: {
                  product: productId,
                  type: 'out',
                  concept: 'cancellation',
                  warehouse: 'RECEPTION',
                  quantity: qty,
                  lot: lotId,
                  referenceDocument: `Anulación Recepcion: ${doc.receptionNumber}`,
                  user: userRef,
                  notes: `Reversión por anulación de la recepción ${doc.receptionNumber}.`,
                }
              });
            }

            // Restaurar pendientes en las OC (inverso exacto del cierre).
            await applyReceivedDeltaToPurchaseOrders(
              req,
              buildPoUpdates(doc.items),
              -1,
              `Sistema: Reverso por Anulación de Recepción ${doc.receptionNumber}`
            );
          } catch (err: any) {
            await releaseInventoryReversal(req, 'receptions', doc.id);
            // Payload ya commiteó 'cancelled'; devolverlo a 'completed' evita dejar la
            // recepción congelada con el reverso a medias (la validación de beforeChange
            // ya cubre el caso común; esto protege fallos inesperados de Mongo).
            await restoreStatusRaw(req, 'receptions', doc.id, 'completed');
            console.error(`[Receptions] CRÍTICO: Error revirtiendo la recepción ${doc.receptionNumber}:`, err);
            throw envolver(`No se pudo anular la recepción: ${err.message || 'Desconocido'}`, err);
          }
        }
      }
    ],
    beforeDelete: [
      async ({ req, id }) => {
        await assertDeletableInventoryDoc(req, 'receptions', id, 'una recepción');
      }
    ]
  },
  fields: [
    {
      name: 'printAction',
      type: 'ui',
      admin: {
        position: 'sidebar',
        components: {
          Field: PrintReceptionButton
        }
      }
    },
    {
      name: 'receptionNumber',
      label: 'Nro de Recepción',
      type: 'text',
      required: true,
      unique: true,
    },
    {
      name: 'date',
      label: 'Fecha',
      type: 'date',
      required: true,
      defaultValue: () => new Date(),
      admin: {
        date: { pickerAppearance: 'dayOnly', displayFormat: 'dd/MM/yyyy' }
      }
    },
    {
      name: 'status',
      label: 'Estado',
      type: 'select',
      defaultValue: 'draft',
      options: [
        { label: 'Borrador', value: 'draft' },
        { label: 'Completado', value: 'completed' },
        { label: 'Cancelado', value: 'cancelled' },
      ],
    },
    {
      name: 'purchaseOrder',
      label: 'Órdenes de Compra',
      type: 'relationship',
      relationTo: 'purchase-orders',
      hasMany: true,
      required: true,
      filterOptions: () => {
        return {
          status: {
            not_equals: 'completed',
          },
        };
      },
    },
    // Componente custom oculto, dependemos del UI estándar ahora.
    {
      type: 'row',
      fields: [
        { name: 'invoiceNumber', label: 'N° Factura', type: 'text', admin: { width: '25%' } },
        { name: 'controlNumber', label: 'N° Control', type: 'text', admin: { width: '25%' } },
        { name: 'invoiceDate', label: 'Fecha Emisión Factura', type: 'date', admin: { width: '25%', date: { pickerAppearance: 'dayOnly', displayFormat: 'dd/MM/yyyy' } } },
        { name: 'paymentExpiryDate', label: 'Fecha Vencimiento Pago', type: 'date', admin: { width: '25%', date: { pickerAppearance: 'dayOnly', displayFormat: 'dd/MM/yyyy' } } },
      ]
    },
    {
      name: 'notes',
      label: 'Observaciones',
      type: 'textarea',
    },
    ...inventoryIntegrityFields,
    {
      name: 'items',
      label: 'Artículos de la Recepción',
      type: 'array',
      fields: [
        {
          type: 'row',
          fields: [
            { name: 'productName', label: 'Producto', type: 'text', admin: { readOnly: true, width: '35%' } },
            { name: 'product', type: 'relationship', relationTo: 'productos', required: true, admin: { hidden: true } },
            { name: 'sourcePurchaseOrder', label: 'Cod. Origen', type: 'relationship', relationTo: 'purchase-orders', admin: { width: '15%', readOnly: true } },
            { name: 'quantityExpected', label: 'Cant. Pedida', type: 'number', admin: { readOnly: true, width: '10%' } },
            { name: 'quantityReceived', label: 'Cant. Recibida (Física)', type: 'number', required: true, min: 0, admin: { width: '20%' } },
            { name: 'price', label: 'Costo / Precio ($)', type: 'number', required: true, min: 0, admin: { width: '20%' } },
          ]
        },
        {
          type: 'row',
          fields: [
            { name: 'lotNumber', label: 'Número de Lote Asignado', type: 'text', admin: { width: '50%' } },
            { name: 'expiryDate', label: 'Fecha de Vencimiento', type: 'date', admin: { width: '50%', date: { pickerAppearance: 'dayOnly', displayFormat: 'dd/MM/yyyy' } } }
          ]
        }
      ]
    },
  ]
};

export default Receptions;
