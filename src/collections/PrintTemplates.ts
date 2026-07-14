import { CollectionConfig } from 'payload/types';
import PrintPreview from '../components/PrintPreview';

const PrintTemplates: CollectionConfig = {
  slug: 'print-templates',
  labels: {
    singular: 'Plantilla de Impresión',
    plural: 'Plantillas de Impresión (Maestras)',
  },
  admin: {
    useAsTitle: 'name',
    group: 'Configuración',
    description: 'Configura la identidad visual de tus documentos impresos.',
    hidden: ({ user }: { user: any }) => !user?.menuConfig?.showUtils,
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
      label: 'Tipo de Documento',
      type: 'select',
      required: true,
      unique: true,
      options: [
        { label: 'Factura de Venta (Aclientes)', value: 'invoice' },
        { label: 'Compra a Proveedor', value: 'purchase' },
        { label: 'Comprobante de Pago (CxP)', value: 'payment' },
        { label: 'Nota de Entrega / Comanda', value: 'delivery_note' },
        { label: 'Estado de Cuenta', value: 'statement' },
        { label: 'Kardex de Inventario', value: 'kardex' },
      ],
    },
    {
      name: 'headerLayout',
      label: 'Distribución de Cabecera',
      type: 'select',
      defaultValue: 'left',
      options: [
        { label: 'Logo Izquierda (Clásico)', value: 'left' },
        { label: 'Logo Derecha (Moderno)', value: 'right' },
        { label: 'Centrado (Corporativo)', value: 'center' },
        { label: 'Sin Logo (Minimalista)', value: 'none' },
      ],
      admin: {
        description: 'Define la ubicación del logotipo y el título del documento.',
      }
    },
    {
      name: 'logo',
      label: 'Logo para Impresión',
      type: 'upload',
      relationTo: 'media',
      admin: {
        description: 'Se recomienda usar un logo con fondo transparente (PNG).',
      }
    },
    {
      type: 'row',
      fields: [
        {
          name: 'primaryColor',
          label: 'Color Primario (Tablas/Bordes)',
          type: 'text',
          defaultValue: '#0056b3',
          admin: { width: '50%' }
        },
        {
          name: 'secondaryColor',
          label: 'Color Secundario (Fondos/Textos)',
          type: 'text',
          defaultValue: '#f8f9fa',
          admin: { width: '50%' }
        },
      ]
    },
    {
      name: 'fontFamily',
      label: 'Fuente',
      type: 'select',
      defaultValue: 'arial',
      options: [
        { label: 'Arial', value: 'arial' },
        { label: 'Times New Roman', value: 'times' },
        { label: 'Courier New', value: 'courier' },
        { label: 'Verdana', value: 'verdana' },
        { label: 'Helvetica', value: 'helvetica' },
      ]
    },
    {
      name: 'visibility',
      label: 'Visibilidad de Bloques',
      type: 'group',
      fields: [
        { name: 'showIssuerRIF', label: 'Mostrar RIF Emisor', type: 'checkbox', defaultValue: true },
        { name: 'showIssuerAddress', label: 'Mostrar Dirección Emisor', type: 'checkbox', defaultValue: true },
        { name: 'showIssuerPhone', label: 'Mostrar Teléfono Emisor', type: 'checkbox', defaultValue: true },
        { name: 'showTaxes', label: 'Desglosar Impuestos en Totales', type: 'checkbox', defaultValue: true },
        { name: 'showSignatureArea', label: 'Mostrar Área de Firmas', type: 'checkbox', defaultValue: false },
      ]
    },
    {
      name: 'companyData',
      label: 'Datos de la Empresa (Emisor)',
      type: 'group',
      admin: {
        description: 'Define los datos de tu empresa. Si los dejas en blanco, usarán los predeterminados.',
      },
      fields: [
        { name: 'name', label: 'Nombre Legal / Razón Social', type: 'text', admin: { placeholder: 'Ej: Loan Mayorista S.A.' } },
        { name: 'document', label: 'Documento / RIF', type: 'text', admin: { placeholder: 'Ej: J-50000000-0' } },
        { name: 'address', label: 'Dirección Fiscal', type: 'textarea', admin: { placeholder: 'Ej: Calle Principal...' } },
        { name: 'phone', label: 'Teléfono de Contacto', type: 'text', admin: { placeholder: 'Ej: +58 412 0000000' } },
      ]
    },
    {
      name: 'labels',
      label: 'Diccionario de Etiquetas (Personalización Textual)',
      type: 'group',
      admin: {
        description: 'Sobreescribe los nombres predeterminados de los campos en el documento.',
      },
      fields: [
        { name: 'title', label: 'Título del Documento', type: 'text', admin: { placeholder: 'Ej: FACTURA, NOTA DE DÉBITO' } },
        { name: 'orderLabel', label: 'Etiqueta de ID/Número', type: 'text', admin: { placeholder: 'Ej: Nro de Factura' } },
        { name: 'dateLabel', label: 'Etiqueta de Fecha', type: 'text', admin: { placeholder: 'Ej: Emisión' } },
        { name: 'subtotalLabel', label: 'Etiqueta Subtotal', type: 'text', admin: { placeholder: 'Ej: Monto Neto' } },
        { name: 'taxLabel', label: 'Etiqueta Impuestos', type: 'text', admin: { placeholder: 'Ej: IVA (16%)' } },
        { name: 'totalLabel', label: 'Etiqueta Total', type: 'text', admin: { placeholder: 'Ej: TOTAL A PAGAR' } },
      ]
    },
    {
      name: 'tableColumns',
      label: 'Columnas de la Tabla de Ítems',
      type: 'select',
      hasMany: true,
      defaultValue: ['description', 'quantity', 'price', 'total'],
      options: [
        { label: 'Código (SKU)', value: 'sku' },
        { label: 'Descripción', value: 'description' },
        { label: 'Cantidad', value: 'quantity' },
        { label: 'Precio Unitario', value: 'price' },
        { label: 'IVA / Impuesto', value: 'tax' },
        { label: 'Subtotal Línea', value: 'total' },
      ],
      admin: {
        description: 'Selecciona qué columnas quieres que aparezcan en la tabla principal.',
      }
    },
    {
      name: 'headerText',
      label: 'Texto del Encabezado (Información Fiscal)',
      type: 'richText',
      admin: {
        placeholder: 'Ej: J-12345678-9 | Calle 123, Galpón #5...',
      }
    },
    {
      name: 'footerText',
      label: 'Texto del Pie de Página (Notas Legales)',
      type: 'richText',
      admin: {
        placeholder: 'Ej: GRACIAS POR SU COMPRA. No se aceptan devoluciones después de 24h...',
      }
    },
    {
      name: 'showCompanySeal',
      label: 'Mostrar Sello de Empresa',
      type: 'checkbox',
      defaultValue: false,
    },
    {
      name: 'customCSS',
      label: 'CSS Personalizado (Avanzado)',
      type: 'code',
      admin: {
        language: 'css',
        description: 'Ajustes finos de diseño mediante código.',
      }
    },
    {
      name: 'preview',
      type: 'ui',
      admin: {
        components: {
          Field: PrintPreview,
        }
      }
    }
  ],
};

export default PrintTemplates;
