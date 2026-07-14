import { CollectionConfig } from 'payload/types';

const PurchasesPayments: CollectionConfig = {
  slug: 'pagos-compras',
  labels: {
    singular: 'Pago a Proveedor',
    plural: 'Pagos a Proveedores',
  },
  admin: {
    useAsTitle: 'id',
    defaultColumns: ['cxp', 'date', 'totalAmountBase', 'supplier'],
    group: 'Finanzas',
    hidden: ({ user }: { user: any }) => !user?.menuConfig?.showFinance,
  },
  access: {
    read: ({ req: { user } }) => Boolean(user),
    create: ({ req: { user } }) => Boolean(user),
    update: ({ req: { user } }) => user?.collection === 'admins',
    delete: ({ req: { user } }) => user?.collection === 'admins',
  },
  hooks: {
    afterChange: [
      async ({ doc, operation, req }) => {
        if (operation === 'create' && doc.cxp) {
          const cxpId = typeof doc.cxp === 'object' ? doc.cxp.id : doc.cxp;
          
          // Obtener la CxP actual
          const cxp = await req.payload.findByID({
            collection: 'cxp',
            id: cxpId,
          });

          if (cxp) {
            const newBalance = Math.max(0, (cxp.pendingBalance || 0) - (doc.totalAmountBase || 0));
            let newStatus = 'partial';
            if (newBalance <= 0) newStatus = 'paid';

            await req.payload.update({
              collection: 'cxp',
              id: cxpId,
              data: {
                pendingBalance: newBalance,
                status: newStatus,
              }
            });
            console.log(`[Payments] CxP ${cxpId} actualizada. Nuevo saldo: ${newBalance}`);
          }
        }
      }
    ]
  },
  fields: [
    {
      name: 'cxp',
      label: 'Cuenta por Pagar (Deuda)',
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
      name: 'date',
      label: 'Fecha del Pago',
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
      name: 'totalAmountBase',
      label: 'Total Pagado (Moneda Base $)',
      type: 'number',
      required: true,
      admin: {
        description: 'Suma de todos los métodos de pago convertidos a la moneda base.',
      }
    },
    {
      name: 'methods',
      label: 'Detalle de Métodos de Pago',
      type: 'array',
      required: true,
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'method',
              label: 'Método',
              type: 'select',
              required: true,
              options: [
                { label: 'Efectivo Cash', value: 'cash' },
                { label: 'Zelle', value: 'zelle' },
                { label: 'Transferencia Bancaria', value: 'transfer' },
                { label: 'Pago Móvil / Bs', value: 'pagomovil' },
                { label: 'Otros', value: 'other' },
              ],
              admin: { width: '25%' }
            },
            {
              name: 'currency',
              label: 'Moneda',
              type: 'select',
              defaultValue: 'USD',
              options: [
                { label: 'USD ($)', value: 'USD' },
                { label: 'VES (Bs)', value: 'VES' },
              ],
              admin: { width: '25%' }
            },
            {
              name: 'amount',
              label: 'Monto (En esa moneda)',
              type: 'number',
              required: true,
              admin: { width: '25%' }
            },
            {
              name: 'exchangeRate',
              label: 'Tasa Cambio',
              type: 'number',
              admin: { 
                width: '25%',
                description: 'Solo si es Bs' 
              }
            },
          ]
        }
      ]
    },
    {
      name: 'paymentScreenshots',
      label: 'Comprobantes de Pago (Galería)',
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
      label: 'Notas de la transacción',
      type: 'textarea',
    }
  ],
};

export default PurchasesPayments;
