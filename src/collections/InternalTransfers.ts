import { CollectionConfig } from 'payload/types';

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
    group: 'Inventario',
    defaultColumns: ['date', 'fromWarehouse', 'toWarehouse', 'status'],
    hidden: ({ user }: { user: any }) => !user?.menuConfig?.showInventory,
  },
  access: {
    read: ({ req: { user } }) => Boolean(user),
    create: ({ req: { user } }) => Boolean(user),
    update: ({ req: { user } }) => Boolean(user),
    delete: ({ req: { user } }) => user?.collection === 'admins',
  },
  hooks: {
    afterChange: [
      async ({ doc, previousDoc, operation, req }) => {
        // Solo procesar si pasa a 'completed'
        if (doc.status === 'completed' && previousDoc?.status !== 'completed') {
          console.log(`[Transfers] Procesando traspaso ${doc.id} (${doc.fromWarehouse} -> ${doc.toWarehouse})`);
          
          for (const item of doc.items) {
            const qty = Number(item.quantity) || 0;
            if (qty <= 0) continue;

            const productId = typeof item.product === 'object' ? item.product.id : item.product;
            if (!productId) continue;

            const userRef = req.user ? { relationTo: req.user.collection || 'users', value: req.user.id } : null;

            try {
              // 1. SALIDA del origen
              await req.payload.create({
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

              // 2. ENTRADA al destino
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

              console.log(`[Transfers] Kardex dual generado para producto ${productId}`);
            } catch (err: any) {
              console.error(`[Transfers] CRÍTICO: Error en traspaso para ${productId}:`, err);
              throw new Error(`Error procesando traspaso para ${productId}: ${err.message}`);
            }
          }
        }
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
                if (value <= 0) return 'La cantidad debe ser mayor estricto a 0. No se permiten traspasos vacíos.';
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
