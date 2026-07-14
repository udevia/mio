import { CollectionConfig } from 'payload/types';
import PrintAdjustmentButton from '../components/PrintAdjustmentButton';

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
    group: 'Inventario',
    hidden: ({ user }: { user: any }) => !user?.menuConfig?.showInventory,
  },
  access: {
    read: ({ req: { user } }) => Boolean(user),
    create: ({ req: { user } }) => Boolean(user),
    update: ({ req: { user } }) => Boolean(user),
    delete: ({ req: { user } }) => user?.collection === 'admins',
  },
  hooks: {
    beforeChange: [
      ({ data }) => {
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

        if (isNowCompleted && !wasCompleted && doc.items) {
          console.log(`[InventoryAdjustments] Procesando ajuste completado ${doc.id}. Generando movimientos Kardex...`);
          
          const kardexType = (doc.type === 'increase_adjustment' || doc.type === 'initial_balance') ? 'in' : 'out';

          for (const item of doc.items) {
            const qty = Number(item.quantity) || 0;
            if (qty <= 0) continue;

            const productId = typeof item.product === 'object' ? item.product.id : item.product;
            if (!productId) continue;

            // Mapeo seguro del usuario (Relación Polimórfica)
            let userPolymorphic = null;
            if (req.user) {
              userPolymorphic = {
                relationTo: req.user.collection || 'users',
                value: req.user.id,
              };
            }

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
              console.log(`[InventoryAdjustments] Kardex generado para producto ${productId}`);
            } catch (err: any) {
              console.error(`[InventoryAdjustments] CRÍTICO: Error generando Kardex para producto ${productId}:`, err);
              throw new Error(`Error reservando inventario del producto ${productId}: ${err.message || 'Desconocido'}`);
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
                if (value <= 0) return 'La cantidad debe ser estrictamente mayor a 0.';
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
