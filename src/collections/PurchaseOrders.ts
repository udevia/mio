import { CollectionConfig } from 'payload/types';
import PrintOCButton from '../components/PrintOCButton';

const round2 = (val: any) => {
  const num = Number(val);
  return isNaN(num) ? val : Math.round(num * 100) / 100;
};

const PurchaseOrders: CollectionConfig = {
  slug: 'purchase-orders',
  labels: {
    singular: 'Orden de compra',
    plural: 'Orden de compra',
  },
  admin: {
    useAsTitle: 'searchTitle',
    group: 'Compras',
    defaultColumns: ['poNumber', 'supplier', 'date', 'totalAmount', 'status'],
    hidden: ({ user }: { user: any }) => user?.menuConfig?.showPurchasing === false,
  },
  access: {
    read: ({ req: { user } }) => Boolean(user),
    create: ({ req: { user } }) => Boolean(user),
    update: ({ req: { user } }) => Boolean(user),
    delete: ({ req: { user } }) => user?.collection === 'admins',
  },
  hooks: {
    afterRead: [
      async ({ doc, req }) => {
        // Fallback robusto para registros viejos o búsquedas en tiempo real
        if (!doc.searchTitle && doc.poNumber && doc.supplier) {
          try {
            const supplierId = typeof doc.supplier === 'object' ? doc.supplier.id : doc.supplier;
            const supplier = await req.payload.findByID({
              collection: 'proveedores',
              id: supplierId,
              depth: 0,
            });
            if (supplier) {
              doc.searchTitle = `${doc.poNumber} - ${supplier.name}`;
            }
          } catch (err) {
            doc.searchTitle = doc.poNumber;
          }
        }
        
        if (!doc.searchTitle) doc.searchTitle = doc.poNumber || 'O.C. sin número';
        
        return doc;
      }
    ],
    beforeValidate: [
      async ({ data, req, operation }) => {
        if (!data) return data;
        
        // F6b-01: Autogenerar número de orden de forma secuencial
        if (operation === 'create' && !data.poNumber) {
           // Traemos los últimos 100 registros para encontrar el mayor número OC- real
           const recentPOs = await req.payload.find({
             collection: 'purchase-orders',
             sort: '-createdAt',
             limit: 200,
           });
           
           let maxNum = 0;
           for (const po of recentPOs.docs) {
              if (po.poNumber && typeof po.poNumber === 'string' && po.poNumber.startsWith('OC-')) {
                 const num = parseInt(po.poNumber.replace('OC-', ''), 10);
                 if (!isNaN(num) && num > maxNum) {
                    maxNum = num;
                 }
              }
           }
           
           const nextNum = maxNum + 1;
           data.poNumber = `OC-${String(nextNum).padStart(4, '0')}`;
        }
        
        // Validar que el proveedor exista
        if (data.supplier) {
          const supplierId = typeof data.supplier === 'object' ? data.supplier.id : data.supplier;
          const supplierExists = await req.payload.findByID({
            collection: 'proveedores',
            id: supplierId,
            depth: 0,
          }).catch(() => null);
          
          if (!supplierExists) {
            throw new Error(`El proveedor seleccionado ya no existe en la base de datos.`);
          }
        }

        // Validar items
        if (data.items && Array.isArray(data.items)) {
          for (const item of data.items) {
            const qty = Number(item.quantity) || 0;
            const cost = Number(item.estimatedCost) || 0;

            if (qty <= 0) {
              throw new Error('La cantidad pedida debe ser mayor a 0 en todos los productos.');
            }
            if (cost <= 0) {
              throw new Error('El costo estimado debe ser mayor a 0 en todos los productos.');
            }

            // Validar que el producto exista
            const productId = typeof item.product === 'object' ? item.product.id : item.product;
            if (productId) {
              const productExists = await req.payload.findByID({
                collection: 'productos',
                id: productId,
                depth: 0,
              }).catch(() => null);
              
              if (!productExists) {
                throw new Error(`Uno de los productos seleccionados ya no existe en la base de datos.`);
              }
            }
          }
        }
        return data;
      }
    ],
    beforeChange: [
      async ({ data, req, operation, originalDoc }) => {
        // Generar Título de Búsqueda (O.C. + Proveedor)
        if (data.poNumber && data.supplier) {
          try {
            const supplierId = typeof data.supplier === 'object' ? data.supplier.id : data.supplier;
            const supplier = await req.payload.findByID({
              collection: 'proveedores',
              id: supplierId,
              depth: 0,
            });
            if (supplier) {
               data.searchTitle = `${data.poNumber} - ${supplier.name}`;
            } else {
               data.searchTitle = data.poNumber;
            }
          } catch (err) {
            data.searchTitle = data.poNumber;
          }
        }

        // Calcular totales estimados y setear pendingQuantity inicial si no existe
        if (data.items && Array.isArray(data.items)) {
          let total = 0;
          data.items = data.items.map((item: any) => {
            const lineTotal = round2((Number(item.quantity) || 0) * (Number(item.estimatedCost) || 0));
            item.totalLine = lineTotal;
            total += lineTotal;
            
            // Recalcular siempre el pending (por si compras modifica la cantidad)
            const rcv = Number(item.receivedQuantity) || 0;
            const requested = Number(item.quantity) || 0;
            item.pendingQuantity = Math.max(0, requested - rcv);
            item.receivedQuantity = rcv;
            return item;
          });
          data.totalAmount = round2(total);
        }

        // Auditoría de Cambios
        if (operation === 'update' && originalDoc) {
           const originalCheck = (originalDoc.items || []).map((i: any) => `${typeof i.product === 'object' ? i.product?.id : i.product}-${i.quantity}`).join('|');
           const newCheck = (data.items || []).map((i: any) => `${typeof i.product === 'object' ? i.product?.id : i.product}-${i.quantity}`).join('|');
           
           if (originalCheck !== newCheck) {
              if (!data.reasonForChange) {
                 throw new Error('ATENCIÓN: Se detectó alteración en las líneas o cantidades. Se requiere especificar el Motivo de Modificación.');
              }

              const hist = data.modificationHistory || originalDoc.modificationHistory || [];
              hist.push({
                 date: new Date().toISOString(),
                 user: req.user ? req.user.id : 'Sistema',
                 reason: data.reasonForChange
              });
              data.modificationHistory = hist;
              data.reasonForChange = null; // Limpiar para el próximo uso
           }
        }

        return data;
      }
    ]
  },
  fields: [
    {
      name: 'searchTitle',
      label: 'Identificación O.C.',
      type: 'text',
      admin: {
        hidden: true, // Se genera automáticamente en el hook
      }
    },
    {
      name: 'poNumber',
      label: 'Número de Orden',
      type: 'text',
      unique: true,
      required: false,
      admin: {
        placeholder: 'Autogenerado al guardar',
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
        position: 'sidebar',
      }
    },
    {
      name: 'printAction',
      type: 'ui',
      admin: {
        position: 'sidebar',
        components: {
          Field: PrintOCButton
        }
      }
    },
    {
      name: 'printOptions',
      label: 'Personalización de Impresión',
      type: 'group',
      admin: {
        position: 'sidebar',
      },
      fields: [
        {
          name: 'primaryColor',
          label: 'Color Primario (Tema)',
          type: 'text',
          admin: { description: 'Ej: #059669 para verde' }
        },
        {
          name: 'overrideLogo',
          label: 'Logo Alternativo (Especial)',
          type: 'upload',
          relationTo: 'media',
        },
        {
          name: 'customFooter',
          label: 'Nota / Pie de Página Especial',
          type: 'textarea',
          admin: {
            placeholder: 'Ej: Favor entregar antes de las 10:00 AM...',
          }
        }
      ]
    },
    {
      name: 'date',
      label: 'Fecha de Emisión',
      type: 'date',
      defaultValue: () => new Date(),
      required: true,
      admin: {
        position: 'sidebar',
        date: {
          pickerAppearance: 'dayOnly',
          displayFormat: 'dd/MM/yyyy',
        }
      }
    },
    {
      name: 'status',
      label: 'Estado de la Orden',
      type: 'select',
      defaultValue: 'draft',
      required: true,
      options: [
        { label: 'Borrador (Draft)', value: 'draft' },
        { label: 'Enviada (Esperando Mercancía)', value: 'sent' },
        { label: 'Recibida Parcial', value: 'partial' },
        { label: 'Completada / Cerrada', value: 'completed' },
        { label: 'Cancelada', value: 'cancelled' },
      ],
      admin: {
        position: 'sidebar',
      }
    },
    {
      name: 'totalAmount',
      label: 'Monto Total Estimado',
      type: 'number',
      admin: {
        readOnly: true,
        position: 'sidebar',
      }
    },
    {
      name: 'notes',
      label: 'Instrucciones / Notas',
      type: 'textarea',
    },
    {
      name: 'items',
      label: 'Productos Pedidos',
      type: 'array',
      required: true,
      minRows: 1,
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'product',
              label: 'Producto',
              type: 'relationship',
              relationTo: 'productos',
              required: true,
              admin: { width: '50%' }
            },
            {
              name: 'quantity',
              label: 'Cantidad pedida',
              type: 'number',
              required: true,
              min: 0,
              admin: { width: '25%' }
            },
            {
              name: 'estimatedCost',
              label: 'Costo Estimado ($)',
              type: 'number',
              required: true,
              min: 0,
              admin: { width: '20%' }
            },
            {
              name: 'receivedQuantity',
              label: 'Recibido',
              type: 'number',
              defaultValue: 0,
              admin: { width: '15%', readOnly: true }
            },
            {
              name: 'pendingQuantity',
              label: 'Pendiente',
              type: 'number',
              admin: { width: '15%', readOnly: true }
            }
          ]
        },
        {
          name: 'totalLine',
          label: 'Total Línea',
          type: 'number',
          admin: {
            readOnly: true,
            hidden: true,
          }
        }
      ]
    },
    {
      name: 'reasonForChange',
      label: 'Motivo de Modificación de Cantidades',
      type: 'textarea',
      admin: {
        description: 'Obligatorio si se alteran las cantidades o productos de una orden previamente guardada.',
      }
    },
    {
      name: 'modificationHistory',
      label: 'Historial de Modificaciones (Auditoría)',
      type: 'array',
      admin: {
        readOnly: true,
      },
      fields: [
        { name: 'date', label: 'Fecha de Cambio', type: 'text' },
        { name: 'user', label: 'Usuario', type: 'text' },
        { name: 'reason', label: 'Motivo Registrado', type: 'textarea' }
      ]
    }
  ]
};

export default PurchaseOrders;
