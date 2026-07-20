import { CollectionConfig } from 'payload/types';
import path from 'path';
import { anyOf, isSupervisor, publicAccess, can, hiddenUnless } from '../access';

const FinancialDocuments: CollectionConfig = {
  slug: 'financial-docs',
  labels: {
    singular: 'Documento Financiero',
    plural: 'Documentos Financieros (Bóveda)',
  },
  admin: {
    useAsTitle: 'filename',
    group: 'Cuentas por pagar',
    description: 'Bóveda de documentos sensibles (Facturas, Pagos, Retenciones). Acceso restringido.',
    hidden: hiddenUnless('showFinance'),
  },
  access: {
    // Admins con permiso de finanzas + supervisores pueden ver/gestionar
    read: anyOf(isSupervisor, can('finance', 'read')),
    create: publicAccess, // clientes invitados suben comprobantes en Checkout
    update: anyOf(isSupervisor, can('finance', 'update')),
    delete: can('finance', 'delete'),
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
