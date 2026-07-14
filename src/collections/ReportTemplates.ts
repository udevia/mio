import { CollectionConfig } from 'payload/types';
import ReportPreviewV2 from '../components/ReportPreviewV2';

const ReportTemplates: CollectionConfig = {
  slug: 'report-templates',
  labels: {
    singular: 'Plantilla de Reporte (V2)',
    plural: 'Plantillas de Reportes (Laboratorio)',
  },
  admin: {
    useAsTitle: 'name',
    group: 'Laboratorio',
    description: 'Formatos experimentales con motor HTML/Handlebars.',
  },
  access: {
    read: ({ req: { user } }) => Boolean(user),
    create: ({ req: { user } }) => user?.collection === 'admins',
    update: ({ req: { user } }) => user?.collection === 'admins',
    delete: ({ req: { user } }) => user?.collection === 'admins',
  },
  fields: [
    {
      name: 'name',
      label: 'Nombre del Formato',
      type: 'text',
      required: true,
    },
    {
      name: 'slug',
      label: 'Slug Identificador',
      type: 'text',
      required: true,
      unique: true,
      admin: {
        description: 'Ej: factura-v2, nota-entrega-v2',
      }
    },
    {
      name: 'dataSource',
      label: 'Colección de Datos (Base)',
      type: 'select',
      options: [
        { label: 'Facturas / Ordenes', value: 'ordenes' },
        { label: 'Compras', value: 'compras' },
        { label: 'Recepciones', value: 'receptions' },
        { label: 'Ordenes de Compra', value: 'purchase-orders' },
        { label: 'Ajustes de Inventario', value: 'inventory-adjustments' },
        { label: 'Productos / Kardex', value: 'productos' },
      ],
      required: true,
    },
    {
      name: 'htmlContent',
      label: 'Estructura HTML (Handlebars)',
      type: 'code',
      admin: {
        language: 'html',
      },
    },
    {
      name: 'cssContent',
      label: 'Estilos CSS',
      type: 'code',
      admin: {
        language: 'css',
      },
    },
    {
      name: 'testId',
      label: 'ID de Documento para Pruebas',
      type: 'text',
      admin: {
        description: 'Pega un ID real de la colección elegida para ver el preview con datos reales.',
      }
    },
    {
      name: 'isActive',
      label: 'Activar como Predeterminado',
      type: 'checkbox',
      defaultValue: false,
      admin: {
        description: 'Si se activa, el ERP usará esta plantilla en lugar de la estática (Precaución).',
      }
    },
    {
      name: 'preview',
      type: 'ui',
      admin: {
        components: {
          Field: ReportPreviewV2,
        }
      }
    }
  ],
};

export default ReportTemplates;
