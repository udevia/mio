import { CollectionConfig } from 'payload/types';
import InventoryTransformer from '../components/InventoryTransformer';

const TransformationOrders: CollectionConfig = {
  slug: 'transformation-orders',
  labels: {
    singular: 'Orden de Transformación',
    plural: 'Órdenes de Transformación',
  },
  admin: {
    useAsTitle: 'id',
    defaultColumns: ['id', 'createdAt', 'status', 'totalItems'],
    group: 'Inventario',
    components: {
      views: {
        List: InventoryTransformer,
      }
    }
  },
  access: {
    read: ({ req: { user } }) => Boolean(user),
    create: ({ req: { user } }) => Boolean(user),
    update: ({ req: { user } }) => Boolean(user),
    delete: ({ req: { user } }) => user?.collection === 'admins',
  },
  fields: [
    {
      name: 'status',
      type: 'select',
      defaultValue: 'pending',
      required: true,
      options: [
        { label: 'Pendiente (Borrador)', value: 'pending' },
        { label: 'Completada (Inventario Afectado)', value: 'completed' },
        { label: 'Cancelada', value: 'cancelled' },
      ],
      admin: {
        position: 'sidebar',
      }
    },
    {
      name: 'items',
      type: 'array',
      required: true,
      fields: [
        {
          name: 'unitProduct',
          type: 'relationship',
          relationTo: 'productos',
          required: true,
        },
        {
          name: 'bulkProduct',
          type: 'relationship',
          relationTo: 'productos',
          required: true,
        },
        {
          name: 'qtyToTransform',
          label: 'Bultos a Transformar',
          type: 'number',
          required: true,
        },
        {
          name: 'unitsPerBulto',
          type: 'number',
          required: true,
        }
      ]
    },
    {
      name: 'notes',
      type: 'textarea',
      label: 'Notas / Observaciones',
    },
    {
      name: 'processedAt',
      type: 'date',
      admin: {
        readOnly: true,
        position: 'sidebar',
      }
    },
    {
      name: 'processedBy',
      type: 'relationship',
      relationTo: ['admins', 'supervisores'],
      admin: {
        readOnly: true,
        position: 'sidebar',
      }
    }
  ],
};

export default TransformationOrders;
