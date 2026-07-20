import { CollectionConfig } from 'payload/types';
import { crudAccess, hiddenUnless } from '../access';

const CxP: CollectionConfig = {
  slug: 'cxp',
  labels: {
    singular: 'Cuenta por Pagar',
    plural: 'Cuentas por Pagar (Deudas)',
  },
  admin: {
    useAsTitle: 'purchase',
    defaultColumns: ['purchase', 'supplier', 'totalAmount', 'pendingBalance', 'status'],
    group: 'Cuentas por pagar',
    hidden: hiddenUnless('showFinance'),
  },
  access: crudAccess('finance'),
  fields: [
    {
      name: 'purchase',
      label: 'Factura de Compra',
      type: 'relationship',
      relationTo: 'compras',
      required: true,
      admin: {
        readOnly: true,
      }
    },
    {
      name: 'supplier',
      label: 'Proveedor',
      type: 'relationship',
      relationTo: 'proveedores',
      required: true,
      admin: {
        readOnly: true,
      }
    },
    {
      type: 'row',
      fields: [
        {
          name: 'totalAmount',
          label: 'Monto Total Facturado',
          type: 'number',
          required: true,
          admin: {
            readOnly: true,
            width: '33%',
          }
        },
        {
          name: 'pendingBalance',
          label: 'Saldo Pendiente',
          type: 'number',
          required: true,
          admin: {
            readOnly: true,
            width: '33%',
          }
        },
        {
          name: 'status',
          label: 'Estado de Cuenta',
          type: 'select',
          defaultValue: 'open',
          options: [
            { label: 'Abierta (Pendiente)', value: 'open' },
            { label: 'Pago Parcial', value: 'partial' },
            { label: 'Liquidada (Pagada)', value: 'paid' },
            { label: 'Anulada', value: 'cancelled' },
          ],
          admin: {
            width: '33%',
          }
        },
      ]
    },
    {
      type: 'row',
      fields: [
        {
          name: 'issueDate',
          label: 'Fecha Emisión',
          type: 'date',
          admin: {
            width: '50%',
            date: {
              pickerAppearance: 'dayOnly',
              displayFormat: 'dd/MM/yyyy',
            },
          }
        },
        {
          name: 'dueDate',
          label: 'Fecha de Vencimiento',
          type: 'date',
          admin: {
            width: '50%',
            date: {
              pickerAppearance: 'dayOnly',
              displayFormat: 'dd/MM/yyyy',
            },
          }
        },
      ]
    },
    {
      name: 'attachments',
      label: 'Documentos Adjuntos (Galería de Soporte)',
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
      label: 'Notas / Observaciones',
      type: 'textarea',
    },
  ],
};

export default CxP;
