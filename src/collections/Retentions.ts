import { CollectionConfig } from 'payload/types';
import { crudAccess } from '../access';

const Retentions: CollectionConfig = {
  slug: 'retenciones-compras',
  labels: {
    singular: 'Retención de IVA',
    plural: 'Retenciones de IVA',
  },
  admin: {
    useAsTitle: 'id',
    defaultColumns: ['cxp', 'amount', 'date', 'supplier'],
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
      name: 'cxp',
      label: 'Cuenta por Pagar relacionada',
      type: 'relationship',
      relationTo: 'cxp',
      required: true,
    },
    {
      name: 'supplier',
      label: 'Proveedor',
      type: 'relationship',
      relationTo: 'proveedores',
      required: true,
    },
    {
      name: 'amount',
      label: 'Monto Retenido (Bs/USD)',
      type: 'number',
      required: true,
      admin: {
        description: 'Generalmente el 75% del IVA facturado.',
      }
    },
    {
      name: 'date',
      label: 'Fecha del Comprobante',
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
      name: 'retentionImages',
      label: 'Comprobantes de Retención (Galería)',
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

export default Retentions;
