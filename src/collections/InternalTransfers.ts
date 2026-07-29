import { CollectionConfig } from 'payload/types';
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
  envolver,
} from './inventory-doc-integrity';

const round4 = (val: any) => {
  const num = Number(val);
  return isNaN(num) ? val : Math.round(num * 10000) / 10000;
};

const InternalTransfers: CollectionConfig = {
  slug: 'internal-transfers',
  labels: {
    singular: 'Traspaso entre Almacenes',
    plural: 'Traspasos entre Almacenes',
  },
  admin: {
    useAsTitle: 'id',
    defaultColumns: ['date', 'fromWarehouse', 'toWarehouse', 'status'],
  },
  access: crudAccess('inventory'),
  hooks: {
    beforeChange: [
      ({ data, originalDoc, operation }) => {
        assertDocumentLifecycle({
          data,
          originalDoc,
          operation,
          serializeItem: (i: any) => `${relId(i.product)}-${i.quantity}`,
          frozenFields: ['fromWarehouse', 'toWarehouse'],
        });
        return data;
      }
    ],
    afterChange: [
      async ({ doc, previousDoc, operation, req }) => {
        const userRef = req.user ? { relationTo: req.user.collection || 'users', value: req.user.id } : null;

        // Solo procesar si pasa a 'completed'
        if (doc.status === 'completed' && previousDoc?.status !== 'completed') {
          // Lock atómico: impide que un re-completado o dos requests concurrentes dupliquen el traspaso.
          const claimed = await claimInventoryProcessing(req, 'internal-transfers', doc.id);
          if (!claimed) {
            console.warn(`[Transfers] Traspaso ${doc.id} ya aplicó inventario. Se omite re-proceso.`);
            return;
          }

          console.log(`[Transfers] Procesando traspaso ${doc.id} (${doc.fromWarehouse} -> ${doc.toWarehouse})`);

          // Compensación best-effort: si el IN falla tras el OUT, el stock salía del
          // origen y nunca llegaba al destino (stock perdido, sin reversa).
          const compensations: Array<{ product: any; type: 'in' | 'out'; warehouse: string; quantity: number; lot?: any }> = [];
          try {
            for (const item of doc.items) {
              const qty = Number(item.quantity) || 0;
              if (qty <= 0) continue;

              const productId = relId(item.product);
              if (!productId) continue;

              // 1. SALIDA del origen (consume lotes FEFO; el movimiento registra el desglose)
              const outMove: any = await req.payload.create({
                collection: 'inventory-movements',
                req,
                data: {
                  product: productId,
                  type: 'out',
                  warehouse: doc.fromWarehouse,
                  concept: 'transfer',
                  quantity: qty,
                  referenceDocument: `Traspaso Nro: ${doc.id}`,
                  user: userRef,
                  notes: `Salida por transferencia a ${doc.toWarehouse}. ${doc.notes || ''}`,
                }
              });
              compensations.push({ product: productId, type: 'in', warehouse: doc.fromWarehouse, quantity: qty });

              // 2. ENTRADA al destino, replicando los lotes que salieron del origen.
              //    Antes la entrada no llevaba lote: el destino acumulaba stock sin
              //    lotes y el origen perdía los suyos (divergencia sistémica).
              const allocations = (outMove?.lotDetails || []).filter((a: any) => a?.lotNumber);
              if (allocations.length > 0) {
                for (const alloc of allocations) {
                  const allocLotId = relId(alloc.lot);
                  let lotInfo: any = null;
                  if (allocLotId) {
                    lotInfo = await req.payload.findByID({ collection: 'inventory-lots', id: allocLotId, depth: 0 }).catch(() => null);
                  }
                  await req.payload.create({
                    collection: 'inventory-movements',
                    req,
                    data: {
                      product: productId,
                      type: 'in',
                      warehouse: doc.toWarehouse,
                      concept: 'transfer',
                      quantity: alloc.quantity,
                      lotNumber: alloc.lotNumber,
                      expiryDate: lotInfo?.expiryDate || undefined,
                      referenceDocument: `Traspaso Nro: ${doc.id}`,
                      user: userRef,
                      notes: `Entrada por transferencia desde ${doc.fromWarehouse} (Lote: ${alloc.lotNumber}). ${doc.notes || ''}`,
                    }
                  });
                  compensations.push({ product: productId, type: 'out', warehouse: doc.toWarehouse, quantity: alloc.quantity });
                }
              } else {
                await req.payload.create({
                  collection: 'inventory-movements',
                  req,
                  data: {
                    product: productId,
                    type: 'in',
                    warehouse: doc.toWarehouse,
                    concept: 'transfer',
                    quantity: qty,
                    referenceDocument: `Traspaso Nro: ${doc.id}`,
                    user: userRef,
                    notes: `Entrada por transferencia desde ${doc.fromWarehouse}. ${doc.notes || ''}`,
                  }
                });
                compensations.push({ product: productId, type: 'out', warehouse: doc.toWarehouse, quantity: qty });
              }

              console.log(`[Transfers] Kardex dual generado para producto ${productId}`);
            }
          } catch (fatalErr: any) {
            console.error(`[Transfers] CRÍTICO: Error en traspaso ${doc.id}. Compensando movimientos aplicados...`, fatalErr);
            for (const comp of compensations.reverse()) {
              try {
                await req.payload.create({
                  collection: 'inventory-movements',
                  req,
                  data: {
                    product: comp.product,
                    type: comp.type,
                    warehouse: comp.warehouse as any,
                    concept: 'cancellation',
                    quantity: comp.quantity,
                    referenceDocument: `Reverso Traspaso (fallo): ${doc.id}`,
                    user: userRef,
                    notes: `Compensación automática por fallo del traspaso ${doc.id}.`,
                  }
                });
              } catch (compErr) {
                console.error('[Transfers] No se pudo compensar un movimiento:', compErr);
              }
            }
            await releaseInventoryProcessing(req, 'internal-transfers', doc.id);
            try {
              await (req.payload as any).collections['internal-transfers'].Model.updateOne(
                { _id: doc.id },
                { $set: { status: 'draft' } }
              );
            } catch (revertErr) {
              console.error(`[Transfers] No se pudo devolver el traspaso ${doc.id} a 'draft':`, revertErr);
            }
            throw envolver(`Error procesando traspaso: ${fatalErr.message}`, fatalErr);
          }
        }

        // ANULACIÓN: completed → cancelled repone origen y descarga destino, una sola vez.
        if (doc.status === 'cancelled' && previousDoc?.status === 'completed' && doc.items) {
          const claimed = await claimInventoryReversal(req, 'internal-transfers', doc.id);
          if (!claimed) {
            console.warn(`[Transfers] Traspaso ${doc.id} ya fue revertido. Se omite.`);
            return;
          }
          try {
            const movModel = (req.payload as any).collections['inventory-movements'].Model;
            for (const item of doc.items) {
              const qty = Number(item.quantity) || 0;
              if (qty <= 0) continue;
              const productId = relId(item.product);
              if (!productId) continue;

              // 1. Reponer el ORIGEN primero: el 'in'+cancellation localiza el OUT
              //    original por referencia y restaura sus lotes exactos. Debe crearse
              //    antes que los OUT de anulación para que el motor no confunda el origen.
              await req.payload.create({
                collection: 'inventory-movements',
                req,
                data: {
                  product: productId,
                  type: 'in',
                  warehouse: doc.fromWarehouse,
                  concept: 'cancellation',
                  quantity: qty,
                  referenceDocument: `Anulación Traspaso: ${doc.id}`,
                  user: userRef,
                  notes: `Reversión de origen por anulación del traspaso ${doc.id}.`,
                }
              });

              // 2. Descargar el DESTINO, lote por lote según lo que entró.
              const inMoves = await movModel.find({
                product: productId,
                type: 'in',
                concept: 'transfer',
                referenceDocument: `Traspaso Nro: ${doc.id}`,
              });
              const lotsIn = (inMoves || []).filter((m: any) => m.lot);
              if (lotsIn.length > 0) {
                for (const m of lotsIn) {
                  await req.payload.create({
                    collection: 'inventory-movements',
                    req,
                    data: {
                      product: productId,
                      type: 'out',
                      warehouse: doc.toWarehouse,
                      concept: 'cancellation',
                      quantity: Math.abs(Number(m.quantity) || 0),
                      // m viene de un find crudo de Mongoose: m.lot es ObjectId, no
                      // un doc poblado. String() da el hex; relId(ObjectId) daría el Buffer.
                      lot: m.lot ? String(m.lot) : undefined,
                      referenceDocument: `Anulación Traspaso: ${doc.id}`,
                      user: userRef,
                      notes: `Descargo de destino por anulación del traspaso ${doc.id}.`,
                    }
                  });
                }
              } else {
                // Traspaso legacy (sin lotes en destino): reverso solo de bucket.
                await req.payload.create({
                  collection: 'inventory-movements',
                  req,
                  data: {
                    product: productId,
                    type: 'out',
                    warehouse: doc.toWarehouse,
                    concept: 'cancellation',
                    quantity: qty,
                    referenceDocument: `Anulación Traspaso: ${doc.id}`,
                    user: userRef,
                    notes: `Descargo de destino por anulación del traspaso ${doc.id}.`,
                  }
                });
              }
            }
          } catch (err: any) {
            await releaseInventoryReversal(req, 'internal-transfers', doc.id);
            // Payload ya commiteó 'cancelled'; devolverlo a 'completed' para no dejar
            // el traspaso congelado con el inventario a medio revertir.
            await restoreStatusRaw(req, 'internal-transfers', doc.id, 'completed');
            console.error(`[Transfers] CRÍTICO: Error revirtiendo traspaso ${doc.id}:`, err);
            throw envolver(`Error revirtiendo el traspaso ${doc.id}: ${err.message}`, err);
          }
        }
      }
    ],
    beforeDelete: [
      async ({ req, id }) => {
        await assertDeletableInventoryDoc(req, 'internal-transfers', id, 'un traspaso');
      }
    ]
  },
  fields: [
    {
      type: 'row',
      fields: [
        {
          name: 'fromWarehouse',
          label: 'Almacén de Origen',
          type: 'select',
          required: true,
          options: [
            { label: 'Sala de Ventas (Disponible)', value: 'MAIN' },
            { label: 'Recepción (Staging)', value: 'RECEPTION' },
            { label: 'Showroom (Exhibición)', value: 'SHOWROOM' },
            { label: 'Mermas / Dañados', value: 'DAMAGED' },
          ],
          admin: { width: '50%' }
        },
        {
          name: 'toWarehouse',
          label: 'Almacén de Destino',
          type: 'select',
          required: true,
          options: [
            { label: 'Sala de Ventas (Disponible)', value: 'MAIN' },
            { label: 'Recepción (Staging)', value: 'RECEPTION' },
            { label: 'Showroom (Exhibición)', value: 'SHOWROOM' },
            { label: 'Mermas / Dañados', value: 'DAMAGED' },
          ],
          admin: { width: '50%' },
          validate: (value, { data }) => {
            if (value === data.fromWarehouse) {
              return 'El almacén de destino no puede ser igual al de origen.';
            }
            return true;
          }
        }
      ]
    },
    {
      type: 'row',
      fields: [
        {
          name: 'status',
          label: 'Estado',
          type: 'select',
          required: true,
          defaultValue: 'draft',
          options: [
            { label: 'Borrador', value: 'draft' },
            { label: 'Completado (Aplica Inventario)', value: 'completed' },
            { label: 'Cancelado (Revierte Inventario)', value: 'cancelled' },
          ],
          admin: { width: '50%' }
        },
        {
          name: 'date',
          label: 'Fecha',
          type: 'date',
          defaultValue: () => new Date(),
          required: true,
          admin: { width: '50%' }
        }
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
      label: 'Productos a Trasladar',
      type: 'array',
      required: true,
      minRows: 1,
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'product',
              label: 'Producto',
              type: 'relationship',
              relationTo: 'productos',
              required: true,
              admin: { width: '70%' }
            },
            {
              name: 'quantity',
              label: 'Cantidad',
              type: 'number',
              required: true,
              min: 0,
              validate: (value) => {
                if (!(value > 0)) return `La cantidad a traspasar debe ser mayor a 0 (se recibio ${value ?? 'vacio'}). No se permiten traspasos vacios.`;
                return true;
              },
              hooks: {
                beforeChange: [({ value }) => round4(value)],
              },
              admin: { width: '30%' }
            }
          ]
        }
      ]
    }
  ]
};

export default InternalTransfers;
