import { CollectionConfig } from 'payload/types';
import PrintAdjustmentButton from '../components/PrintAdjustmentButton';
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
  inventoryErrorMessage,
  envolver,
} from './inventory-doc-integrity';

const round4 = (val: any) => {
  const num = Number(val);
  return isNaN(num) ? val : Math.round(num * 10000) / 10000;
};

const InventoryAdjustments: CollectionConfig = {
  slug: 'inventory-adjustments',
  labels: {
    singular: 'Ajuste de Inventario',
    plural: 'Ajustes de Inventario',
  },
  admin: {
    useAsTitle: 'id',
    defaultColumns: ['createdAt', 'type', 'status', 'totalItems'],
  },
  access: crudAccess('inventory'),
  hooks: {
    beforeChange: [
      ({ data, originalDoc, operation }) => {
        // Ciclo de vida: nunca completed→draft, cancelado queda congelado,
        // ítems/almacén/tipo intocables tras aplicar inventario.
        assertDocumentLifecycle({
          data,
          originalDoc,
          operation,
          serializeItem: (i: any) => `${relId(i.product)}-${i.quantity}`,
          frozenFields: ['warehouse', 'type'],
        });

        if (data.items && Array.isArray(data.items)) {
          data.totalItems = round4(data.items.reduce((acc: number, item: any) => acc + (Number(item.quantity) || 0), 0));
        }
        return data;
      }
    ],
    afterChange: [
      async ({ doc, previousDoc, operation, req }) => {
        const isNowCompleted = doc.status === 'completed';
        const wasCompleted = previousDoc?.status === 'completed';

        const kardexType = (doc.type === 'increase_adjustment' || doc.type === 'initial_balance') ? 'in' : 'out';

        // Mapeo seguro del usuario (Relación Polimórfica)
        const userPolymorphic = req.user ? {
          relationTo: req.user.collection || 'users',
          value: req.user.id,
        } : null;

        if (isNowCompleted && !wasCompleted && doc.items) {
          // Lock atómico: si otro proceso (o un re-completado) ya aplicó este documento, no duplicar.
          const claimed = await claimInventoryProcessing(req, 'inventory-adjustments', doc.id);
          if (!claimed) {
            console.warn(`[InventoryAdjustments] Ajuste ${doc.id} ya aplicó inventario. Se omite re-proceso.`);
            return;
          }

          console.log(`[InventoryAdjustments] Procesando ajuste completado ${doc.id}. Generando movimientos Kardex...`);
          // Compensación best-effort (sin transacción real): reversos de lo ya aplicado si algo falla.
          const compensations: Array<{ product: string; quantity: number }> = [];
          try {
            for (const item of doc.items) {
              const qty = Number(item.quantity) || 0;
              if (qty <= 0) continue;

              const productId = relId(item.product);
              if (!productId) continue;

              try {
                await req.payload.create({
                  collection: 'inventory-movements',
                  req, // Pasar req para transacción
                  data: {
                    product: String(productId),
                    type: kardexType,
                    concept: doc.type,
                    warehouse: doc.warehouse || 'MAIN', // Localizar el ajuste en el almacén seleccionado
                    quantity: qty,
                    referenceDocument: `Documento de Ajuste Nro: ${doc.id}`,
                    user: userPolymorphic,
                    notes: doc.notes || `Generado por ajuste de inventario masivo.`,
                  }
                });
                compensations.push({ product: String(productId), quantity: qty });
                console.log(`[InventoryAdjustments] Kardex generado para producto ${productId}`);
              } catch (err: any) {
                console.error(`[InventoryAdjustments] CRÍTICO: Error generando Kardex para producto ${productId}:`, err);
                throw envolver(inventoryErrorMessage(err, productId), err);
              }
            }
          } catch (fatalErr: any) {
            for (const comp of compensations.reverse()) {
              try {
                await req.payload.create({
                  collection: 'inventory-movements',
                  req,
                  data: {
                    product: comp.product,
                    type: kardexType === 'in' ? 'out' : 'in',
                    concept: 'cancellation',
                    warehouse: doc.warehouse || 'MAIN',
                    quantity: comp.quantity,
                    referenceDocument: `Reverso Ajuste (fallo): ${doc.id}`,
                    user: userPolymorphic,
                    notes: `Compensación automática por fallo al aplicar el ajuste ${doc.id}.`,
                  }
                });
              } catch (compErr) {
                console.error('[InventoryAdjustments] No se pudo compensar un movimiento:', compErr);
              }
            }
            await releaseInventoryProcessing(req, 'inventory-adjustments', doc.id);
            // Devolver a 'draft' con el Model crudo: el estado debe reflejar que no quedó aplicado.
            try {
              await (req.payload as any).collections['inventory-adjustments'].Model.updateOne(
                { _id: doc.id },
                { $set: { status: 'draft' } }
              );
            } catch (revertErr) {
              console.error(`[InventoryAdjustments] No se pudo devolver el ajuste ${doc.id} a 'draft':`, revertErr);
            }
            throw fatalErr;
          }
        }

        // ANULACIÓN: completed → cancelled genera contra-asientos (storno) una sola vez.
        if (doc.status === 'cancelled' && previousDoc?.status === 'completed' && doc.items) {
          const claimed = await claimInventoryReversal(req, 'inventory-adjustments', doc.id);
          if (!claimed) {
            console.warn(`[InventoryAdjustments] Ajuste ${doc.id} ya fue revertido. Se omite.`);
            return;
          }
          try {
            for (const item of doc.items) {
              const qty = Number(item.quantity) || 0;
              if (qty <= 0) continue;
              const productId = relId(item.product);
              if (!productId) continue;

              // El contra-asiento 'in'+cancellation restaura los lotes exactos del
              // movimiento original (lo resuelve el motor por referenceDocument).
              await req.payload.create({
                collection: 'inventory-movements',
                req,
                data: {
                  product: String(productId),
                  type: kardexType === 'in' ? 'out' : 'in',
                  concept: 'cancellation',
                  warehouse: doc.warehouse || 'MAIN',
                  quantity: qty,
                  referenceDocument: `Anulación Ajuste: ${doc.id}`,
                  user: userPolymorphic,
                  notes: `Reversión por anulación del documento de ajuste ${doc.id}.`,
                }
              });
            }
          } catch (err: any) {
            await releaseInventoryReversal(req, 'inventory-adjustments', doc.id);
            await restoreStatusRaw(req, 'inventory-adjustments', doc.id, 'completed');
            console.error(`[InventoryAdjustments] CRÍTICO: Error revirtiendo ajuste ${doc.id}:`, err);
            throw envolver(`Error revirtiendo el ajuste ${doc.id}: ${err.message || 'Desconocido'}`, err);
          }
        }
      }
    ],
    beforeDelete: [
      async ({ req, id }) => {
        await assertDeletableInventoryDoc(req, 'inventory-adjustments', id, 'un ajuste de inventario');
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
          Field: PrintAdjustmentButton
        }
      }
    },
    {
      name: 'type',
      type: 'select',
      required: true,
      label: 'Concepto / Tipo de Ajuste',
      options: [
        { label: 'Cargos al Inventario (+)', value: 'increase_adjustment' },
        { label: 'Descargos de Inventario (-)', value: 'decrease_adjustment' },
        { label: 'Descargo por Consumo Interno (-)', value: 'internal_consumption' },
        { label: 'Descargo por Merma (-)', value: 'shrinkage' },
        { label: 'Balance Inicial (+)', value: 'initial_balance' },
      ],
      admin: {
        position: 'sidebar',
        description: 'Determina si las cantidades ingresadas sumarán o restarán del stock.',
      }
    },
    {
      name: 'status',
      type: 'select',
      label: 'Estado del Documento',
      required: true,
      defaultValue: 'draft',
      options: [
        { label: 'Borrador (No afecta stock)', value: 'draft' },
        { label: 'Aplicado (Afecta Kardex)', value: 'completed' },
        { label: 'Cancelado (Revierte Kardex)', value: 'cancelled' },
      ],
      admin: {
        position: 'sidebar',
        description: 'Atención: Una vez marcado como Aplicado, se generarán los Kardex. No se puede deshacer.',
      }
    },
    {
      name: 'warehouse',
      label: 'Almacén a ajustar',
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
        description: 'Ubica el ajuste en el almacén físico correspondiente.',
      }
    },
    {
      name: 'date',
      type: 'date',
      label: 'Fecha de Operación',
      required: true,
      defaultValue: () => new Date(),
      admin: {
        position: 'sidebar',
        date: {
          pickerAppearance: 'dayAndTime',
        },
      }
    },
    {
      name: 'totalItems',
      type: 'number',
      label: 'Total de Unidades Afectadas',
      hooks: {
        beforeChange: [({ value }) => round4(value)],
      },
      admin: {
        position: 'sidebar',
        readOnly: true,
      }
    },
    {
      name: 'notes',
      type: 'textarea',
      label: 'Observaciones / Motivo de Ajuste',
      required: true,
      admin: {
        description: 'Explica obligatoriamente el motivo del ajuste, merma o consumo.',
      }
    },
    ...inventoryIntegrityFields,
    {
      name: 'items',
      label: 'Productos (SKUs)',
      type: 'array',
      required: true,
      minRows: 1,
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'product',
              type: 'relationship',
              relationTo: 'productos',
              required: true,
              label: 'Seleccionar Producto',
              admin: {
                width: '70%',
              }
            },
            {
              name: 'quantity',
              type: 'number',
              required: true,
              min: 0,
              label: 'Cantidad a ajustar',
              validate: (value) => {
                // Decir el valor recibido: Payload envuelve esto en un
                // "The following field is invalid: items.N.quantity" que por si solo
                // no dice que estuvo mal.
                if (!(value > 0)) return `La cantidad a ajustar debe ser mayor a 0 (se recibio ${value ?? 'vacio'}).`;
                return true;
              },
              hooks: {
                beforeChange: [({ value }) => round4(value)],
              },
              admin: {
                width: '30%',
              }
            }
          ]
        }
      ]
    },
  ],
};

export default InventoryAdjustments;
