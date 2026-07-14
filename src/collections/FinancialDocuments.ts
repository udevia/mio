import { CollectionConfig } from 'payload/types';
import path from 'path';

const FinancialDocuments: CollectionConfig = {
  slug: 'financial-docs',
  labels: {
    singular: 'Documento Financiero',
    plural: 'Documentos Financieros (Bóveda)',
  },
  admin: {
    useAsTitle: 'filename',
    group: 'Finanzas',
    description: 'Bóveda de documentos sensibles (Facturas, Pagos, Retenciones). Acceso restringido.',
    hidden: ({ user }: { user: any }) => !user?.menuConfig?.showFinance,
  },
  access: {
    // Solo Admins y Supervisores pueden ver o gestionar documentos financieros
    read: ({ req: { user } }) => {
      if (!user) return false;
      return user.collection === 'admins' || user.collection === 'supervisores';
    },
    create: () => true, // Habilitado para que clientes invitados puedan subir comprobantes en Checkout
    update: ({ req: { user } }) => {
      if (!user) return false;
      return user.collection === 'admins' || user.collection === 'supervisores';
    },
    delete: ({ req: { user } }) => {
      if (!user) return false;
      return user.collection === 'admins';
    },
  },
  upload: {
    staticDir: path.resolve(__dirname, '../../media/financial'),
    staticURL: '/media/financial',
    adminThumbnail: 'thumbnail',
    imageSizes: [
      {
        name: 'thumbnail',
        width: 400,
        height: 300,
        position: 'centre',
      },
    ],
  },
  fields: [
    {
      name: 'alt',
      label: 'Descripción del Documento',
      type: 'text',
      required: true,
    },
    {
      name: 'documentType',
      label: 'Tipo de Documento',
      type: 'select',
      options: [
        { label: 'Factura de Compra', value: 'invoice' },
        { label: 'Comprobante de Pago', value: 'payment' },
        { label: 'Retención de IVA', value: 'retention' },
        { label: 'Nota de Crédito', value: 'credit_note' },
        { label: 'Anticipo', value: 'advance' },
        { label: 'Otro', value: 'other' },
      ],
      admin: {
        position: 'sidebar',
      }
    }
  ],
};

export default FinancialDocuments;
