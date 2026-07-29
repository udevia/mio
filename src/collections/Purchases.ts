import { CollectionConfig } from 'payload/types';
import payload from 'payload';
import { logAudit } from '../hooks/audit';
import PrintPurchaseButton from '../components/PrintPurchaseButton';
import PriceUtilitySync from '../components/PriceUtilitySync';
import { crudAccess } from '../access';
import {
  inventoryIntegrityFields,
  claimInventoryReversal,
  releaseInventoryReversal,
  restoreStatusRaw,
  assertDocumentLifecycle,
  assertDeletableInventoryDoc,
  relId,
  inventoryErrorMessage,
  reglaNegocio,
  envolver,
} from './inventory-doc-integrity';

// Construye el update de producto. Sin campos addToSet devuelve el $set clásico.
// Con addToSet usa un PIPELINE de agregación que NORMALIZA el campo a array antes de
// unir: si en la BD el campo quedó como string plano (dato legado de imports/A2 —
// p.ej. 'supplier'), un $addToSet clásico lanza "Cannot apply $addToSet to non-array
// field" y aborta el guardado de la compra. Con $setUnion sobre el valor normalizado
// la compra nunca falla por este motivo. Requiere Mongo 4.2+ (prod corre 7.0).
// ponytail: $setUnion ve "id" (string) y ObjectId("id") como distintos, así que un
// supplier legado string puede quedar duplicado en la lista (cosmético, no rompe).
// Limpieza definitiva = migración de tipos del array (script aparte).
export const buildProductUpdate = (
  setData: Record<string, any>,
  addToSetData?: Record<string, any>,
): Record<string, any> | any[] => {
  const addEntries = Object.entries(addToSetData || {}).filter(
    ([, v]) => v !== undefined && v !== null,
  );

  if (addEntries.length === 0) {
    return { $set: setData };
  }

  const pipelineSet: Record<string, any> = {};
  // Los valores de setData van como $literal para que el pipeline no interprete un
  // string tipo "$campo" como referencia a un campo.
  for (const [k, v] of Object.entries(setData || {})) pipelineSet[k] = { $literal: v };
  for (const [field, val] of addEntries) {
    const values = Array.isArray(val) ? val : [val];
    const path = `$${field}`;
    pipelineSet[field] = {
      $setUnion: [
        {
          $cond: [
            { $eq: [{ $type: path }, 'array'] },
            path,
            { $cond: [{ $in: [{ $type: path }, ['missing', 'null']] }, [], [path]] },
          ],
        },
        values,
      ],
    };
  }
  return [{ $set: pipelineSet }];
};

// Helper para actualizar SOLO un campo en MongoDB sin tocar 'quantity'
// Evita la race condition donde payload.update() hace $set del documento completo
const safeUpdateProductField = async (payloadRef: any, productId: string, setData: Record<string, any>, addToSetData?: Record<string, any>) => {
  const productModel = payloadRef.collections['productos'].Model;
  await productModel.updateOne({ _id: productId }, buildProductUpdate(setData, addToSetData));
  // Auditoría: escritura Mongo cruda (bypass de hooks). Registra qué campos se tocaron.
  const changes: Record<string, any> = {};
  for (const k of Object.keys(setData || {})) changes[k] = { after: setData[k] };
  for (const k of Object.keys(addToSetData || {})) changes[k] = { added: (addToSetData as any)[k] };
  logAudit({ collectionSlug: 'productos', docId: String(productId), operation: 'update', changes, sourceOverride: 'raw_mongo' });
};

const round2 = (val: any) => {
  const num = Number(val);
  return isNaN(num) ? val : Math.round(num * 100) / 100;
};

const round4 = (val: any) => {
  const num = Number(val);
  return isNaN(num) ? val : Math.round(num * 10000) / 10000;
};

const Purchases: CollectionConfig = {
  slug: 'compras',
  labels: {
    singular: 'Compra de mercancia',
    plural: 'Compra de mercancia',
  },
  admin: {
    useAsTitle: 'invoiceNumber',
    defaultColumns: ['invoiceNumber', 'supplier', 'date', 'totalAmount', 'status'],
  },
  access: crudAccess('purchasing'),
  hooks: {
    beforeChange: [
      async ({ data, req, originalDoc, operation }) => {
        // Ciclo de vida: nunca completed→draft, cancelado congelado, ítems intocables
        // tras completar (el toggle completed→draft→completed duplicaba el Kardex).
        assertDocumentLifecycle({
          data,
          originalDoc,
          operation,
          serializeItem: (i: any) => `${relId(i.product)}-${i.quantity}`,
          frozenFields: ['warehouse'],
        });

        // GUARD DE ANULACIÓN: al pasar completed→cancelled, validar que el almacén
        // destino aún tenga la mercancía ANTES de commitear. Si ya se vendió/movió,
        // el reverso fallaría a mitad; bloquear aquí da error limpio sin tocar stock.
        if (originalDoc?.status === 'completed' && data.status === 'cancelled' && Array.isArray(originalDoc.items)) {
          const productModel = (req.payload as any).collections['productos'].Model;
          const targetField: Record<string, string> = { MAIN: 'stockMain', RECEPTION: 'stockReception', SHOWROOM: 'stockShowroom', DAMAGED: 'stockDamaged' };
          const field = targetField[originalDoc.warehouse || 'MAIN'] || 'stockMain';
          const needByProduct: Record<string, number> = {};
          for (const item of originalDoc.items) {
            const qty = Number(item.quantity) || 0;
            if (qty <= 0) continue;
            const pid = relId(item.product);
            if (pid) needByProduct[pid] = (needByProduct[pid] || 0) + qty;
          }
          for (const [pid, need] of Object.entries(needByProduct)) {
            const prod = await productModel.findById(pid);
            const available = Number(prod?.[field]) || 0;
            if (available < need) {
              throw reglaNegocio(`No se puede anular la compra: el producto "${prod?.title || pid}" ya no tiene ${need} unidades en ${originalDoc.warehouse || 'MAIN'} (disponible ${available}). Probablemente ya se vendió; regularice el inventario antes de anular.`);
            }
          }
        }

        // F3-01: Idempotencia - No permitir doble importación
        if (data.receptionSource) {
           const rcId = typeof data.receptionSource === 'object' ? data.receptionSource.id : data.receptionSource;
           // Solo bloquea si YA existe una compra COMPLETADA con esta recepción.
           // Una compra en 'draft' (incl. una revertida por fallo en el afterChange)
           // NO debe bloquear el reintento: de lo contrario la recepción queda
           // "importada" para siempre tras un error que sí se revirtió.
           const existingPurchase = await req.payload.find({
             collection: 'compras',
             where: {
               and: [
                 { receptionSource: { equals: rcId } },
                 { status: { equals: 'completed' } },
               ],
             },
             limit: 1
           });

           if (existingPurchase.docs.length > 0 && existingPurchase.docs[0].id !== originalDoc?.id) {
             // Nombrar la compra que ya la consumió: sin eso el operador no sabe si el
             // duplicado es suyo ni dónde mirar, y reintenta a ciegas.
             const yaHecha: any = existingPurchase.docs[0];
             const ref = yaHecha.invoiceNumber ? `factura ${yaHecha.invoiceNumber}` : `compra ${yaHecha.id}`;
             throw reglaNegocio(`Esta Recepción ya fue importada en la ${ref}. No se puede importar dos veces.`);
           }
        }

        // Auto-precarga desde Recepción si está seleccionada y los items están vacíos
        if (data.receptionSource && (!data.items || data.items.length === 0)) {
           const rcId = typeof data.receptionSource === 'object' ? data.receptionSource.id : data.receptionSource;
           try {
             const rc = await req.payload.findByID({
               collection: 'receptions',
               id: rcId,
               depth: 0,
             });

             if (rc && rc.items) {
               console.log(`[Purchases] Importando ${rc.items.length} ítems desde Recepción ${rcId}...`);
               data.items = rc.items.map((item: any) => ({
                  product: item.product,
                  quantity: item.quantityReceived,
                  unitCost: item.price || 0,
                  lotNumber: item.lotNumber,
                  expiryDate: item.expiryDate,
                  tasaIva: '16',
                  esGravable: true,
                }));
             }
           } catch (err) {
             console.error(`[Purchases] Error importando desde recepción:`, err);
           }
        }

        // Calcular los totales de la compra con desglose fiscal (Fase 28)
        if (data.items && Array.isArray(data.items)) {
          let totalExento = 0;
          let baseImponible = 0;
          let totalIva = 0;
          let subtotalGral = 0;

          data.items = data.items.map((item: any) => {
            const qty = round4(Number(item.quantity) || 0);
            const cost = round2(Number(item.unitCost) || 0);
            const lineTotal = round2(qty * cost);
            
            item.quantity = qty;
            item.unitCost = cost;
            item.totalLine = lineTotal;

            // Lógica Fiscal por Línea
            const tasa = Number(item.tasaIva) || 0;
            if (tasa === 0) {
              totalExento += lineTotal;
            } else {
              baseImponible += lineTotal;
              totalIva += round2(lineTotal * (tasa / 100));
            }
            
            subtotalGral += lineTotal;
            return item;
          });
          
          data.subtotal = round2(subtotalGral);
          data.totalExento = round2(totalExento);
          data.baseImponible = round2(baseImponible);
          data.taxAmount = round2(totalIva); // Mantenemos taxAmount por compatibilidad pero es el totalIva
          data.totalAmount = round2(totalExento + baseImponible + totalIva);
        }

        // Validación al COMPLETAR: cantidad y costo unitario > 0. Va en beforeChange
        // (no en el validate del campo) porque Payload saltea la validación de campo en
        // los guardados en borrador, y esta colección guarda en modo draft.
        if (
          data.status === 'completed' &&
          originalDoc?.status !== 'completed' &&
          Array.isArray(data.items)
        ) {
          for (const item of data.items) {
            const q = Number(item.quantity) || 0;
            const c = Number(item.unitCost) || 0;
            if (q <= 0) {
              throw reglaNegocio('La cantidad comprada debe ser mayor a 0 en todos los ítems.');
            }
            if (c <= 0) {
              throw reglaNegocio('El costo unitario debe ser mayor a 0 en todos los ítems.');
            }
          }
        }

        // GUARD DE ATOMICIDAD (Camino A+guard): si esta compra está vinculada a una
        // Recepción y va a pasar a 'completed', validar que RECEPTION tenga stock
        // suficiente ANTES de que Payload commitee el cambio de estado. Sin esto, el
        // afterChange acreditaría MAIN y dejaría el status en 'completed' aunque el
        // descargo de RECEPTION falle (no hay transacción real: los writes de stock en
        // InventoryMovements son $inc crudos sin sesión y no se revierten).
        if (
          data.receptionSource &&
          data.status === 'completed' &&
          originalDoc?.status !== 'completed' &&
          Array.isArray(data.items)
        ) {
          const needByProduct: Record<string, number> = {};
          for (const item of data.items) {
            const qty = Number(item.quantity) || 0;
            /* istanbul ignore next -- inalcanzable: la validación previa (status completed) ya lanza si qty<=0, así que aquí qty siempre es > 0 */
            if (qty <= 0) continue;
            const pid = typeof item.product === 'object' ? item.product.id : item.product;
            if (!pid) continue;
            needByProduct[pid] = (needByProduct[pid] || 0) + qty;
          }

          for (const [pid, need] of Object.entries(needByProduct)) {
            const prod = await req.payload.findByID({ collection: 'productos', id: pid, depth: 0 });
            const available = Number(prod?.stockReception) || 0;
            if (available < need) {
              throw reglaNegocio(
                `Stock insuficiente en RECEPCIÓN para "${prod?.title || pid}": requiere ${need}, disponible ${available}. La compra no se puede completar.`
              );
            }
          }
        }

        return data;
      }
    ],
    afterChange: [
      async ({ doc, previousDoc, operation, req }) => {
        // Si la compra pasa de borrador a completada, o se crea directamente como completada
        const isNowCompleted = doc.status === 'completed';
        const wasCompleted = previousDoc?.status === 'completed';

        if (isNowCompleted && !wasCompleted && doc.items) {
          console.log(`[Purchases] Procesando compra completada ${doc.invoiceNumber}. Generando Kardex...`);

          // ROLLBACK COMPENSATORIO: el afterChange corre DESPUÉS de que Payload ya
          // commiteó status='completed'. Sin transacción real (Mongo standalone), un
          // throw aquí dejaría la compra en 'completed' y la recepción bloqueada. Por
          // eso envolvemos todo el proceso: ante CUALQUIER error revertimos
          // status->draft y cxpIndexed->false con el Model crudo (sin hooks, sin
          // recursión) y re-lanzamos el error original.
          // Movimientos aplicados, para compensarlos (reverso) si algo falla luego.
          const compensations: Array<{ product: any; type: 'in' | 'out'; warehouse: string; quantity: number; lotNumber?: any; concept: string; notes: string }> = [];
          try {
          for (const item of doc.items) {
            const qty = Number(item.quantity) || 0;
            if (qty <= 0) continue;

            const productId = typeof item.product === 'object' ? item.product.id : item.product;
            if (!productId) continue;

            try {
              // 1. Si viene de una RECEPCIÓN, descargar PRIMERO de RECEPTION (Traspaso Implícito).
              //    Esta es la pata validada (guard atómico $gte en InventoryMovements): debe correr
              //    ANTES de acreditar MAIN. Si RECEPTION no alcanza, lanza aquí y MAIN nunca se infla
              //    —mismo orden salida-primero que usa InternalTransfers—.
              if (doc.receptionSource) {
                console.log(`[Purchases] Factura vinculada a Recepción. Descargando de RECEPTION para mover a ${doc.warehouse || 'MAIN'}...`);
                await req.payload.create({
                  collection: 'inventory-movements',
                  req,
                  data: {
                    product: productId,
                    type: 'out',
                    warehouse: 'RECEPTION',
                    concept: 'transfer',
                    quantity: qty,
                    lotNumber: item.lotNumber, // Muy importante: descargar del lote correcto
                    referenceDocument: `Facturación OC: ${doc.invoiceNumber || doc.id}`,
                    user: req.user ? {
                      relationTo: req.user.collection || 'users',
                      value: req.user.id
                    } : null,
                    notes: `Descargo de Recepción para paso a Sala (Facturación final).`,
                  }
                });
                compensations.push({ product: productId, type: 'in', warehouse: 'RECEPTION', quantity: qty, lotNumber: item.lotNumber, concept: 'transfer', notes: `Reverso descargo RECEPTION (fallo compra ${doc.invoiceNumber || doc.id})` });
              }

              // 2. Acreditar el almacén de destino (Kardex de entrada por compra).
              await req.payload.create({
                collection: 'inventory-movements',
                req, // Habilitar soporte de transacción lógica
                data: {
                  product: productId,
                  type: 'in',
                  concept: 'purchase',
                  warehouse: doc.warehouse || 'MAIN',
                  quantity: qty,
                  referenceDocument: `Compra: ${doc.invoiceNumber || doc.id}`,
                  lotNumber: item.lotNumber,
                  expiryDate: item.expiryDate,
                  user: req.user ? {
                    relationTo: req.user.collection || 'users',
                    value: req.user.id
                  } : null,
                  notes: `Entrada por factura de compra a proveedor.`,
                }
              });
              compensations.push({ product: productId, type: 'out', warehouse: doc.warehouse || 'MAIN', quantity: qty, lotNumber: item.lotNumber, concept: 'purchase', notes: `Reverso entrada compra (fallo ${doc.invoiceNumber || doc.id})` });

              // 3. Actualizar el Costo, Precio y Utilidad en el Producto
              // ⚠️ CRÍTICO: Usamos el Model directamente con $set selectivo para evitar race conditions con quantity.
              const updateData: Record<string, any> = {
                lastPurchaseCost: Number(item.unitCost) || 0,
              };

              // Si se definió un nuevo precio o utilidad durante la compra, actualizarlos
              if (item.newPrice) updateData.price = Number(item.newPrice);
              if (item.newProfitMargin !== undefined && item.newProfitMargin !== null) {
                updateData.profitMargin = Number(item.newProfitMargin);
              }

              const supplierId = typeof doc.supplier === 'object' ? doc.supplier.id : doc.supplier;
              await safeUpdateProductField(req.payload, productId, updateData, { supplier: supplierId });

              console.log(`[Purchases] Kardex y datos maestros (Costo/Precio/Utilidad) actualizados para ${productId}`);
            } catch (err: any) {
              console.error(`[Purchases] CRÍTICO: Error generando Kardex para producto ${productId}:`, err);
              throw envolver(inventoryErrorMessage(err, productId), err);
            }
          }

          // 3. Crear Registro en CxP (Cuentas por Pagar) - Fase 29
          if (!doc.cxpIndexed) {
            try {
              console.log(`[Purchases] Generando cuenta por pagar (CxP) para factura ${doc.invoiceNumber}...`);
              await req.payload.create({
                collection: 'cxp',
                data: {
                  purchase: doc.id,
                  supplier: typeof doc.supplier === 'object' ? doc.supplier.id : doc.supplier,
                  totalAmount: doc.totalAmount,
                  pendingBalance: doc.totalAmount,
                  status: 'open',
                  issueDate: doc.issueDate || doc.date,
                  dueDate: doc.dueDate || doc.date,
                  attachments: (doc.invoiceImages || []).map((img: any) => ({
                    image: typeof img.image === 'object' ? img.image.id : img.image 
                  })),
                  notes: `Generado automáticamente desde la compra ${doc.invoiceNumber}.`,
                }
              });

              // Marcar como indexado para evitar duplicados
              await req.payload.update({
                collection: 'compras',
                id: doc.id,
                data: {
                  cxpIndexed: true,
                }
              });
              console.log(`[Purchases] CxP creada exitosamente.`);

              // 4. Si es de CONTADO, registrar el PAGO automático - Fase 33
              if (doc.paymentCondition === 'contado' && doc.paymentDetails) {
                console.log(`[Purchases] Registrando pago automático por compra de CONTADO...`);
                await req.payload.create({
                  collection: 'pagos-compras',
                  data: {
                    cxp: doc.id, // Veremos si esto vincula bien o necesitamos el ID de la CxP creada arriba
                    supplier: typeof doc.supplier === 'object' ? doc.supplier.id : doc.supplier,
                    date: doc.date || new Date(),
                    totalAmountBase: doc.totalAmount, // Pago total
                    methods: [
                      {
                        method: doc.paymentDetails.method,
                        currency: doc.paymentDetails.currency,
                        amount: doc.paymentDetails.amount,
                        exchangeRate: doc.paymentDetails.exchangeRate || 1,
                      }
                    ],
                    paymentScreenshots: (doc.paymentDetails.paymentImages || []).map((img: any) => ({
                      image: typeof img.image === 'object' ? img.image.id : img.image 
                    })),
                    notes: `Pago automático (Contado) - Factura ${doc.invoiceNumber}`,
                  }
                });
                console.log(`[Purchases] Pago de contado registrado.`);
              }
            } catch (err: any) {
              console.error(`[Purchases] CRÍTICO: Error creando CxP/Pago:`, err);
              throw envolver(`Error al generar las cuentas por pagar de esta compra: ${err.message}`, err);
            }
          }
          } catch (fatalErr: any) {
            // Compensación de STOCK (best-effort, sin transacción real): revertir en
            // orden inverso los inventory-movements ya aplicados, para dejar el stock
            // como antes de la compra y evitar doble conteo al reintentar.
            for (const comp of compensations.reverse()) {
              try {
                await req.payload.create({
                  collection: 'inventory-movements',
                  req,
                  data: {
                    product: comp.product,
                    type: comp.type,
                    warehouse: comp.warehouse as any,
                    concept: comp.concept as any,
                    quantity: comp.quantity,
                    lotNumber: comp.lotNumber,
                    user: req.user ? { relationTo: req.user.collection || 'users', value: req.user.id } : null,
                    notes: comp.notes,
                  }
                });
              } catch (compErr) {
                console.error('[Purchases] No se pudo compensar un movimiento de stock:', compErr);
              }
            }
            // Devolver la compra a 'draft': el estado refleja que la operación no quedó
            // aplicada y la recepción queda libre para reintento.
            try {
              const comprasModel = (req.payload as any).collections['compras'].Model;
              await comprasModel.updateOne(
                { _id: doc.id },
                { $set: { status: 'draft', cxpIndexed: false } }
              );
              logAudit({
                collectionSlug: 'compras', docId: String(doc.id), operation: 'update', req,
                changes: { status: { before: 'completed', after: 'draft' }, cxpIndexed: { after: false } },
                sourceOverride: 'raw_mongo',
              });
              console.error(`[Purchases] Compra ${doc.invoiceNumber || doc.id} revertida a 'draft' tras fallo.`);
            } catch (revertErr) {
              console.error(`[Purchases] No se pudo revertir la compra a 'draft':`, revertErr);
            }
            throw fatalErr;
          }
        }

        // ANULACIÓN: completed → cancelled revierte el Kardex una sola vez.
        // Por cada ítem: (1) 'in' de vuelta a RECEPTION si venía de recepción — se crea
        // PRIMERO para que el motor localice el OUT original ("Facturación OC: X") y
        // restaure sus lotes exactos; (2) 'out' del almacén destino sobre el lote que
        // ingresó la compra. La CxP asociada NO se toca automáticamente (puede tener
        // pagos aplicados): se reporta para gestión manual.
        if (doc.status === 'cancelled' && previousDoc?.status === 'completed' && doc.items) {
          const claimed = await claimInventoryReversal(req, 'compras', doc.id);
          if (!claimed) {
            console.warn(`[Purchases] Compra ${doc.invoiceNumber || doc.id} ya fue revertida. Se omite.`);
            return;
          }
          try {
            const lotsModel = (req.payload as any).collections['inventory-lots'].Model;
            const userRef = req.user ? { relationTo: req.user.collection || 'users', value: req.user.id } : null;
            const targetWarehouse = doc.warehouse || 'MAIN';

            for (const item of doc.items) {
              const qty = Number(item.quantity) || 0;
              if (qty <= 0) continue;
              const productId = relId(item.product);
              if (!productId) continue;

              if (doc.receptionSource) {
                await req.payload.create({
                  collection: 'inventory-movements',
                  req,
                  data: {
                    product: productId,
                    type: 'in',
                    warehouse: 'RECEPTION',
                    concept: 'cancellation',
                    quantity: qty,
                    referenceDocument: `Anulación Compra: ${doc.invoiceNumber || doc.id}`,
                    user: userRef,
                    notes: `Reversión a Recepción por anulación de la compra ${doc.invoiceNumber || doc.id}.`,
                  }
                });
              }

              let lotId: any = undefined;
              if (item.lotNumber) {
                const lotDoc = await lotsModel.findOne({ product: productId, lotNumber: item.lotNumber, warehouse: targetWarehouse });
                lotId = lotDoc?._id?.toString();
              }
              await req.payload.create({
                collection: 'inventory-movements',
                req,
                data: {
                  product: productId,
                  type: 'out',
                  warehouse: targetWarehouse,
                  concept: 'cancellation',
                  quantity: qty,
                  lot: lotId,
                  referenceDocument: `Anulación Compra: ${doc.invoiceNumber || doc.id}`,
                  user: userRef,
                  notes: `Descargo de ${targetWarehouse} por anulación de la compra ${doc.invoiceNumber || doc.id}.`,
                }
              });
            }
            // CxP asociada: si no tiene pagos aplicados, anularla (sale del pasivo);
            // si los tiene, no se puede autorreversar → se deja abierta y se avisa.
            try {
              const cxpRes = await req.payload.find({ collection: 'cxp', where: { purchase: { equals: doc.id } }, limit: 1, overrideAccess: true });
              const cxpDoc = cxpRes.docs[0];
              if (cxpDoc && cxpDoc.status !== 'cancelled') {
                const totalAmount = Number(cxpDoc.totalAmount) || 0;
                const pending = Number(cxpDoc.pendingBalance) || 0;
                const sinPagos = pending >= totalAmount; // nada abonado aún
                if (sinPagos) {
                  await req.payload.update({
                    collection: 'cxp', id: cxpDoc.id, overrideAccess: true,
                    data: { status: 'cancelled', pendingBalance: 0 },
                  });
                  console.log(`[Purchases] CxP ${cxpDoc.id} anulada junto con la compra ${doc.invoiceNumber || doc.id}.`);
                } else {
                  console.warn(`[Purchases] CxP ${cxpDoc.id} de la compra ${doc.invoiceNumber || doc.id} tiene pagos aplicados; NO se anuló automáticamente. Requiere revisión contable (nota de crédito / devolución).`);
                }
              }
            } catch (cxpErr) {
              console.error(`[Purchases] No se pudo procesar la CxP de la compra anulada ${doc.invoiceNumber || doc.id}:`, cxpErr);
            }
          } catch (err: any) {
            await releaseInventoryReversal(req, 'compras', doc.id);
            await restoreStatusRaw(req, 'compras', doc.id, 'completed');
            console.error(`[Purchases] CRÍTICO: Error revirtiendo la compra ${doc.invoiceNumber || doc.id}:`, err);
            throw envolver(`No se pudo anular la compra: ${err.message || 'Desconocido'}`, err);
          }
        }
      }
    ],
    beforeDelete: [
      async ({ req, id }) => {
        await assertDeletableInventoryDoc(req, 'compras', id, 'una compra');
      }
    ]
  },
  fields: [
    {
      name: 'printButton',
      type: 'ui',
      admin: {
        position: 'sidebar',
        components: {
          Field: PrintPurchaseButton,
        }
      }
    },
    {
      name: 'invoiceNumber',
      type: 'text',
      required: true,
      label: 'Número de Factura',
    },
    {
      name: 'supplier',
      label: 'Proveedor',
      type: 'relationship',
      relationTo: 'proveedores',
      required: true,
      admin: {
        position: 'sidebar',
      }
    },
    {
      name: 'receptionSource',
      label: 'Vincular a Recepción',
      type: 'relationship',
      relationTo: 'receptions',
      required: false,
      admin: {
        position: 'sidebar',
        description: 'Si vinculas una recepción, el stock se moverá de Reception a Sala automáticamente.',
      }
    },
    {
      name: 'date',
      type: 'date',
      label: 'Fecha de Compra',
      required: true,
      defaultValue: () => new Date(),
      admin: {
        position: 'sidebar',
        date: {
          pickerAppearance: 'dayOnly',
          displayFormat: 'dd/MM/yyyy',
        },
      }
    },
    {
      name: 'status',
      type: 'select',
      label: 'Estado',
      required: true,
      defaultValue: 'draft',
      options: [
        { label: 'Borrador', value: 'draft' },
        { label: 'Completada', value: 'completed' },
        { label: 'Cancelada (Revierte Kardex)', value: 'cancelled' },
      ],
      admin: {
        position: 'sidebar',
        description: 'Al marcar como Completada, se generarán los movimientos de inventario automáticamente. Para deshacer, use el estado Cancelada (genera los movimientos inversos).',
      }
    },
    ...inventoryIntegrityFields,
    {
      name: 'dueDate',
      type: 'date',
      label: 'Fecha de Vencimiento',
      required: false,
      admin: {
        position: 'sidebar',
        description: 'Plazo para pagar la factura.',
        date: {
          pickerAppearance: 'dayOnly',
          displayFormat: 'dd/MM/yyyy',
        },
      }
    },
    {
      name: 'cxpIndexed',
      type: 'checkbox',
      label: 'Indexado en CxP',
      defaultValue: false,
      admin: {
        hidden: true,
      }
    },
    {
      name: 'warehouse',
      label: 'Almacén de Destino',
      type: 'select',
      required: true,
      defaultValue: 'MAIN',
      options: [
        { label: 'Sala de Ventas (Disponible)', value: 'MAIN' },
        { label: 'Recepción (Staging)', value: 'RECEPTION' },
        { label: 'Showroom (Exhibición)', value: 'SHOWROOM' },
        { label: 'Mermas / Dañados', value: 'DAMAGED' },
      ],
      admin: {
        position: 'sidebar',
        description: 'Define dónde se guardará físicamente la mercancía comprada.',
      }
    },
    {
      name: 'subtotal',
      type: 'number',
      label: 'Subtotal Bruto',
      admin: {
        readOnly: true,
        position: 'sidebar',
      }
    },
    {
      name: 'totalExento',
      type: 'number',
      label: 'Total Exento (0%)',
      admin: {
        readOnly: true,
        position: 'sidebar',
      }
    },
    {
      name: 'baseImponible',
      type: 'number',
      label: 'Base Imponible (Gravable)',
      admin: {
        readOnly: true,
        position: 'sidebar',
      }
    },
    {
      name: 'taxRate',
      type: 'number',
      label: 'Impuestos aplicados (%)',
      defaultValue: 16,
      admin: {
        position: 'sidebar',
        description: 'Porcentaje de impuestos de la factura',
      }
    },
    {
      name: 'taxAmount',
      type: 'number',
      label: 'Monto de Impuestos',
      admin: {
        readOnly: true,
        position: 'sidebar',
      }
    },
    {
      name: 'totalAmount',
      type: 'number',
      label: 'Monto Total de la Factura',
      admin: {
        readOnly: true,
        position: 'sidebar',
      }
    },
    {
      name: 'invoiceImages',
      label: 'Galería de Imágenes de la Factura (Evidencias)',
      type: 'array',
      admin: {
        position: 'sidebar',
      },
      fields: [
        {
          name: 'image',
          type: 'upload',
          relationTo: 'financial-docs',
          required: true,
        }
      ]
    },
    {
      name: 'paymentCondition',
      label: 'Condición de Pago',
      type: 'select',
      defaultValue: 'credito',
      required: true,
      options: [
        { label: 'Contado (Cobro inmediato)', value: 'contado' },
        { label: 'Crédito (A cuenta por pagar)', value: 'credito' },
      ],
      admin: {
        position: 'sidebar',
      }
    },
    {
      name: 'paymentDetails',
      label: 'Datos del Pago (Solo si es Contado)',
      type: 'group',
      admin: {
        condition: (data) => data.paymentCondition === 'contado',
        position: 'sidebar',
      },
      fields: [
        {
          name: 'method',
          label: 'Método',
          type: 'select',
          options: [
            { label: 'Efectivo Cash', value: 'cash' },
            { label: 'Zelle', value: 'zelle' },
            { label: 'Transferencia', value: 'transfer' },
            { label: 'Bs / Pago Móvil', value: 'pagomovil' },
          ],
        },
        {
          type: 'row',
          fields: [
            {
              name: 'currency',
              label: 'Moneda',
              type: 'select',
              options: [
                { label: 'USD', value: 'USD' },
                { label: 'VES', value: 'VES' },
              ],
              admin: { width: '50%' }
            },
            {
              name: 'amount',
              label: 'Monto',
              type: 'number',
              admin: { width: '50%' }
            },
          ]
        },
        {
          name: 'exchangeRate',
          label: 'Tasa Cambio (si aplica)',
          type: 'number',
        },
        {
          name: 'paymentImages',
          label: 'Galería de Pago',
          type: 'array',
          fields: [
            {
              name: 'image',
              type: 'upload',
              relationTo: 'financial-docs',
              required: true,
            }
          ]
        }
      ]
    },
    {
      name: 'printOptions',
      label: 'Opciones de Impresión (Avanzado)',
      type: 'group',
      admin: {
        position: 'sidebar',
      },
      fields: [
        {
          name: 'overrideLogo',
          label: 'Logo Alternativo (Solo esta compra)',
          type: 'upload',
          relationTo: 'media',
        },
        {
          name: 'showPrices',
          label: 'Mostrar Precios en Impresión',
          type: 'checkbox',
          defaultValue: true,
        },
        {
          name: 'primaryColor',
          label: 'Color Primario (Solo esta compra)',
          type: 'text',
          admin: {
            description: 'Ej: #ff0000 para rojo. Sobreescribe el de la plantilla.',
          }
        },
        {
          name: 'secondaryColor',
          label: 'Color de Fondo de Bloques (Solo esta compra)',
          type: 'text',
        },
        {
          name: 'customFooter',
          label: 'Nota / Pie de Página Especial',
          type: 'textarea',
          admin: {
            placeholder: 'Ej: Factura pagada por adelantado. Entregar a nombre de...',
          }
        }
      ]
    },
    {
      name: 'items',
      label: 'Ítems comprados',
      type: 'array',
      required: true,
      minRows: 1,
      validate: (value: any) => {
        if (!value || !Array.isArray(value)) return true;
        for (const item of value) {
          const qty = Number(item.quantity) || 0;
          const cost = Number(item.unitCost) || 0;
          const price = Number(item.newPrice) || 0;
          if (qty <= 0) {
             return `Error: La cantidad comprada debe ser mayor a 0.`;
          }
          if (cost <= 0) {
             return `Error: El costo unitario debe ser mayor a 0.`;
          }
          if (item.newProfitMargin !== undefined && item.newProfitMargin !== null && Number(item.newProfitMargin) < -100) {
             return `Error: El margen de ganancia no puede ser menor a -100%.`;
          }
          if (price > 0 && price < cost) {
            return `Error: El precio de venta ($${price}) no puede ser menor al costo ($${cost}) en uno de los productos.`;
          }
        }
        return true;
      },
      hooks: {
        beforeChange: [
          async ({ value, req }) => {
            if (!value || !Array.isArray(value)) return value;
            
            return await Promise.all(value.map(async (item: any) => {
              const productId = typeof item.product === 'object' ? item.product.id : item.product;
              if (!productId) return item;

              // Si es una carga nueva y faltan los datos "current", traerlos del producto
              if (!item.currentPrice || !item.currentProfitMargin) {
                const prod = await req.payload.findByID({
                  collection: 'productos',
                  id: productId,
                  depth: 0,
                });
                if (prod) {
                  item.currentPrice = prod.price || 0;
                  item.currentProfitMargin = prod.profitMargin || 0;

                  // Lógica de utilidad base si no tiene nueva utilidad ni nuevo precio
                  if (!item.newProfitMargin && !item.newPrice) {
                    item.newProfitMargin = prod.profitMargin || 0;
                    item.newPrice = round2(Number(item.unitCost) * (1 + (item.newProfitMargin / 100)));
                  }
                }
              }

              // Sincronización final antes de guardar si el usuario editó uno solo
              const cost = Number(item.unitCost) || 0;
              if (item.newProfitMargin && !item.newPrice) {
                item.newPrice = round2(cost * (1 + (Number(item.newProfitMargin) / 100)));
              } else if (item.newPrice && (!item.newProfitMargin || item.newProfitMargin === 0)) {
                item.newProfitMargin = cost > 0 ? round2(((Number(item.newPrice) / cost) - 1) * 100) : 0;
              }

              return item;
            }));
          }
        ]
      },
      fields: [
        {
          name: 'product',
          type: 'relationship',
          relationTo: 'productos',
          required: true,
          label: 'Producto',
        },
        {
          type: 'row',
          fields: [
            {
              name: 'quantity',
              type: 'number',
              required: true,
              min: 0,
              label: 'Cantidad',
              hooks: {
                beforeChange: [({ value }) => round4(value)],
              },
              admin: {
                width: '33%',
              }
            },
            {
              name: 'unitCost',
              type: 'number',
              required: true,
              min: 0,
              label: 'Costo Unitario',
              hooks: {
                beforeChange: [({ value }) => round2(value)],
              },
              admin: {
                width: '33%',
              }
            },
            {
              name: 'totalLine',
              type: 'number',
              label: 'Total Línea',
              admin: {
                readOnly: true,
                width: '33%',
              }
            },
            {
              name: 'tasaIva',
              type: 'select',
              label: 'IVA %',
              defaultValue: '16',
              required: true,
              options: [
                { label: 'G (16%)', value: '16' },
                { label: 'R (8%)', value: '8' },
                { label: 'E (Exento)', value: '0' },
              ],
              admin: {
                width: '50%',
              }
            },
            {
              name: 'esGravable',
              type: 'checkbox',
              label: 'Gravable',
              defaultValue: true,
              admin: {
                width: '50%',
                description: 'Desmarcar si el producto no genera IVA.',
              }
            },
            {
              name: 'lotNumber',
              type: 'text',
              label: 'Lote',
              admin: { width: '25%' }
            },
            {
              name: 'expiryDate',
              type: 'date',
              label: 'Vencimiento',
              admin: { 
                width: '25%',
                date: { pickerAppearance: 'dayOnly', displayFormat: 'dd/MM/yyyy' }
              }
            }
          ]
        },
        {
          type: 'row',
          fields: [
            {
              name: 'currentPrice',
              label: 'Precio Actual ($)',
              type: 'number',
              admin: {
                readOnly: true,
                width: '15%',
                description: 'Precio de venta actual en el maestro.',
              }
            },
            {
              name: 'currentProfitMargin',
              label: 'Utilidad Actual (%)',
              type: 'number',
              admin: {
                readOnly: true,
                width: '15%',
                description: 'Margen de ganancia actual.',
              }
            },
            {
              name: 'newProfitMargin',
              label: '% Nueva Utilidad',
              type: 'number',
              required: false,
              min: -100,
              admin: {
                width: '35%',
                description: 'Ajuste el porcentaje deseado para recalcular el precio.',
                components: {
                  Field: PriceUtilitySync,
                }
              }
            },
            {
              name: 'newPrice',
              label: 'Nuevo Precio Venta ($)',
              type: 'number',
              required: false,
              admin: {
                width: '35%',
                description: 'Ajuste el precio final para recalcular la utilidad.',
                components: {
                  Field: PriceUtilitySync,
                }
              }
            },
          ]
        }
      ]
    },
  ],
};

export default Purchases;
