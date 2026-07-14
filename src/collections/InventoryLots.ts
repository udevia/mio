import { CollectionConfig } from 'payload/types';

const InventoryLots: CollectionConfig = {
  slug: 'inventory-lots',
  labels: {
    singular: 'Lote de Inventario',
    plural: 'Lotes de Inventario',
  },
  admin: {
    useAsTitle: 'lotNumber',
    defaultColumns: ['product', 'lotNumber', 'expiryDate', 'warehouse', 'quantity'],
    group: 'Inventario',
    hidden: ({ user }: { user: any }) => !user?.menuConfig?.showInventory,
  },
  access: {
    read: ({ req: { user } }) => Boolean(user),
    create: ({ req: { user } }) => Boolean(user),
    update: ({ req: { user } }) => Boolean(user),
    delete: ({ req: { user } }) => user?.collection === 'admins',
  },
  fields: [
    {
      name: 'product',
      type: 'relationship',
      relationTo: 'productos',
      required: true,
      label: 'Producto',
      index: true,
    },
    {
      name: 'lotNumber',
      type: 'text',
      required: true,
      label: 'Número de Lote',
      index: true,
    },
    {
      name: 'expiryDate',
      type: 'date',
      label: 'Fecha de Vencimiento',
      admin: {
        date: {
          pickerAppearance: 'dayOnly',
          displayFormat: 'dd/MM/yyyy',
        },
      },
      index: true,
    },
    {
      name: 'warehouse',
      label: 'Almacén',
      type: 'select',
      required: true,
      defaultValue: 'MAIN',
      options: [
        { label: 'Sala de Ventas (Disponible)', value: 'MAIN' },
        { label: 'Recepción (Staging)', value: 'RECEPTION' },
        { label: 'Showroom (Exhibición)', value: 'SHOWROOM' },
        { label: 'Mermas / Dañados', value: 'DAMAGED' },
      ],
      index: true,
    },
    {
      name: 'quantity',
      type: 'number',
      required: true,
      defaultValue: 0,
      label: 'Cantidad en Stock',
    },
    {
      name: 'isInitial',
      type: 'checkbox',
      label: '¿Es Lote Inicial?',
      defaultValue: false,
      admin: {
        position: 'sidebar',
      }
    }
  ]
};

export default InventoryLots;
