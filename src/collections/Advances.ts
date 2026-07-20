import { CollectionConfig } from 'payload/types';
import { crudAccess } from '../access';

const SupplierAdvances: CollectionConfig = {
  slug: 'anticipos-proveedores',
  labels: {
    singular: 'Anticipo a Proveedor',
    plural: 'Anticipos a Proveedores',
  },
  admin: {
    useAsTitle: 'id',
    defaultColumns: ['supplier', 'amount', 'balance', 'status', 'date'],
    group: 'Cuentas por pagar',
  },
  access: crudAccess('finance'),
  fields: [
    {
      name: 'supplier',
      label: 'Proveedor',
      type: 'relationship',
      relationTo: 'proveedores',
      required: true,
    },
    {
      type: 'row',
      fields: [
        {
          name: 'amount',
          label: 'Monto del Anticipo',
          type: 'number',
          required: true,
          admin: { width: '33%' }
        },
        {
          name: 'balance',
          label: 'Saldo Disponible',
          type: 'number',
          required: true,
          admin: { width: '33%' }
        },
        {
          name: 'status',
          label: 'Estatus',
          type: 'select',
          defaultValue: 'active',
          options: [
            { label: 'Activo (Disponible)', value: 'active' },
            { label: 'Aplicado (Consumido)', value: 'applied' },
            { label: 'Devuelto', value: 'returned' },
          ],
          admin: { width: '33%' }
        },
      ]
    },
    {
      name: 'date',
      label: 'Fecha de Anticipo',
      type: 'date',
      required: true,
      defaultValue: () => new Date(),
      admin: {
        date: {
          pickerAppearance: 'dayOnly',
          displayFormat: 'dd/MM/yyyy',
        },
      }
    },
    {
      name: 'attachments',
      label: 'Documentos Adjuntos (Galería)',
      type: 'array',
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
      name: 'notes',
      type: 'textarea',
    }
  ],
};

export default SupplierAdvances;
