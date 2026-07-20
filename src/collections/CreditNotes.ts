import { CollectionConfig } from 'payload/types';
import { crudAccess } from '../access';

const SupplierCreditNotes: CollectionConfig = {
  slug: 'notas-credito-proveedores',
  labels: {
    singular: 'Nota de Crédito a Proveedor',
    plural: 'Notas de Crédito a Proveedores',
  },
  admin: {
    useAsTitle: 'id',
    defaultColumns: ['supplier', 'amount', 'type', 'date', 'cxp'],
    group: 'Cuentas por pagar',
  },
  access: crudAccess('finance'),
  hooks: {
    afterChange: [
      async ({ doc, operation, req }) => {
        if (operation === 'create' && doc.cxp) {
          const cxpId = typeof doc.cxp === 'object' ? doc.cxp.id : doc.cxp;
          const cxp = await req.payload.findByID({ collection: 'cxp', id: cxpId });
          if (cxp) {
            const newBalance = Math.max(0, (cxp.pendingBalance || 0) - (doc.amount || 0));
            await req.payload.update({
              collection: 'cxp',
              id: cxpId,
              data: {
                pendingBalance: newBalance,
                status: newBalance <= 0 ? 'paid' : 'partial',
              }
            });
          }
        }
      }
    ]
  },
  fields: [
    {
      name: 'supplier',
      label: 'Proveedor',
      type: 'relationship',
      relationTo: 'proveedores',
      required: true,
    },
    {
      name: 'cxp',
      label: 'Aplicar a Cuenta por Pagar (Opcional)',
      type: 'relationship',
      relationTo: 'cxp',
      admin: {
        description: 'Vincular a una deuda específica para reducir su saldo.',
      }
    },
    {
      type: 'row',
      fields: [
        {
          name: 'amount',
          label: 'Monto de la Nota',
          type: 'number',
          required: true,
          admin: { width: '50%' }
        },
        {
          name: 'type',
          label: 'Tipo de Nota',
          type: 'select',
          defaultValue: 'discount',
          options: [
            { label: 'Descuento Comercial', value: 'discount' },
            { label: 'Devolución de Mercancía', value: 'return' },
            { label: 'Error en Factura', value: 'error' },
          ],
          admin: { width: '50%' }
        },
      ]
    },
    {
      name: 'date',
      label: 'Fecha del Documento',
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
      name: 'triggersInventory',
      label: '¿Afecta Inventario? (Salida)',
      type: 'checkbox',
      defaultValue: false,
      admin: {
        description: 'Si es una devolución física, activar para registrar la salida de stock.',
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

export default SupplierCreditNotes;
