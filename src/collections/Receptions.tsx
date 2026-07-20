import React from 'react';
import { CollectionConfig } from 'payload/types';
import ItemsHeader from '../components/ItemsHeader';
import PrintReceptionButton from '../components/PrintReceptionButton';
import { crudAccess } from '../access';

const Receptions: CollectionConfig = {
  slug: 'receptions',
  labels: {
    singular: 'Recepcion de compra',
    plural: 'Recepcion de compra',
  },
  admin: {
    useAsTitle: 'receptionNumber',
    group: 'Compras',
    defaultColumns: ['receptionNumber', 'purchaseOrder', 'date', 'status'],
  },
  access: crudAccess('purchasing'),
  hooks: {
    beforeChange: [
      async ({ data, req, operation, originalDoc }) => {
        // F2-02: Idempotencia - No permitir alterar items de una recepción ya completada
        if (operation === 'update' && originalDoc?.status === 'completed' && data.status === 'completed') {
          const originalCheck = (originalDoc.items || []).map((i: any) => `${i.product?.id || i.product}-${i.quantityReceived}`).join('|');
          const newCheck = (data.items || []).map((i: any) => `${i.product?.id || i.product}-${i.quantityReceived}`).join('|');
          if (originalCheck !== newCheck) {
            throw new Error('No se pueden modificar los ítems o cantidades de una recepción que ya está Completada.');
          }
        }

        if (data.items && Array.isArray(data.items)) {
          for (const item of data.items) {
            const qty = Number(item.quantityReceived) || 0;
            const price = Number(item.price) || 0;

            if (qty <= 0) {
               throw new Error('La cantidad recibida debe ser mayor a 0 (F2-03).');
            }
            if (price <= 0) {
               throw new Error('El costo/precio de la factura debe ser mayor a 0 (F2-05).');
            }

            const productId = typeof item.product === 'object' ? item.product.id : item.product;
            const poId = typeof item.sourcePurchaseOrder === 'object' ? item.sourcePurchaseOrder.id : item.sourcePurchaseOrder;

            if (productId) {
               // F2-04: Chequeo de decimales
               const prodDoc = await req.payload.findByID({ collection: 'productos', id: productId, depth: 0 }).catch(() => null);
               if (prodDoc && !prodDoc.allowDecimals && !Number.isInteger(qty)) {
                  throw new Error(`El producto "${prodDoc.title || productId}" no permite cantidades con decimales.`);
               }

               // F2-06 y F2-01: Control cruzado con la OC
               if (poId) {
                 const poDoc = await req.payload.findByID({ collection: 'purchase-orders', id: poId, depth: 0 }).catch(() => null);
                 if (!poDoc) throw new Error(`Orden de Compra ${poId} no encontrada.`);

                 const poItem = (poDoc.items || []).find((i: any) => {
                    const pId = typeof i.product === 'object' ? i.product.id : i.product;
                    return pId === productId;
                 });

                 if (!poItem) {
                    throw new Error(`El producto no pertenece a la Orden de Compra asociada (F2-06).`);
                 }

                 // Si estamos completando, verificamos si no excedemos la OC
                 if (data.status === 'completed' && originalDoc?.status !== 'completed') {
                    const alreadyReceived = Number(poItem.receivedQuantity) || 0;
                    const requested = Number(poItem.quantity) || 0;
                    if (alreadyReceived + qty > requested) {
                       throw new Error(`Límite de O.C. alcanzado. Intentó recibir ${alreadyReceived + qty} en total, pero el pedido fue de solo ${requested} unidades (F2-01).`);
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

        if (isNowCompleted && !wasCompleted && doc.items) {
          console.log(`[Receptions] Procesando Recepción ${doc.receptionNumber}...`);
          for (const item of doc.items) {
            const qty = Number(item.quantityReceived) || 0;
            if (qty <= 0) continue;
            const productId = typeof item.product === 'object' ? item.product.id : item.product;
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
                user: req.user ? { relationTo: req.user.collection, value: req.user.id } : undefined
              }
            });
          }

          // ===== ACTUALIZAR ÓRDENES DE COMPRA (Restar Pendientes) =====
          const poUpdates: Record<string, Record<string, number>> = {};
          for (const item of doc.items) {
            const qty = Number(item.quantityReceived) || 0;
            if (qty <= 0) continue;
            
            // sourcePurchaseOrder puede ser string o un objeto poblado
            const poId = item.sourcePurchaseOrder && typeof item.sourcePurchaseOrder === 'object' 
              ? item.sourcePurchaseOrder.id 
              : item.sourcePurchaseOrder;
              
            const productId = item.product && typeof item.product === 'object' ? item.product.id : item.product;
            
            if (poId && productId) {
              if (!poUpdates[poId]) poUpdates[poId] = {};
              poUpdates[poId][productId] = (poUpdates[poId][productId] || 0) + qty;
            }
          }

          // Ejecutar actualizaciones en PurchaseOrders
          for (const poId of Object.keys(poUpdates)) {
            try {
              const poDoc = await req.payload.findByID({ collection: 'purchase-orders', id: poId, depth: 0 });
              if (poDoc && poDoc.items) {
                let currentStatus = poDoc.status;
                const newItems = poDoc.items.map((poItem: any) => {
                  const pId = typeof poItem.product === 'object' ? poItem.product.id : poItem.product;
                  const receivedInThisChunk = poUpdates[poId][pId] || 0;
                  
                  const rcv = (Number(poItem.receivedQuantity) || 0) + receivedInThisChunk;
                  const pend = Math.max(0, (Number(poItem.quantity) || 0) - rcv);
                  
                  return { ...poItem, receivedQuantity: rcv, pendingQuantity: pend };
                });

                // Computar nuevo status general de la PO
                const totalPending = newItems.reduce((acc: number, item: any) => acc + (Number(item.pendingQuantity) || 0), 0);
                const totalOriginal = newItems.reduce((acc: number, item: any) => acc + (Number(item.quantity) || 0), 0);
                
                if (totalPending <= 0) {
                  currentStatus = 'completed';
                } else if (totalPending < totalOriginal) {
                  currentStatus = 'partial';
                }

                await req.payload.update({
                  collection: 'purchase-orders',
                  id: poId,
                  overrideAccess: true,
                  data: {
                    items: newItems,
                    status: currentStatus,
                    reasonForChange: `Sistema: Descuento Automático por Cierre de Recepción ${doc.receptionNumber}`
                  }
                });
                console.log(`[Receptions] O.C. ${poId} saldada parcialmente/totalmente.`);
              }
            } catch (err) {
              console.error(`Error actualizando pendientes de la OC ${poId}`, err);
            }
          }
        }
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
