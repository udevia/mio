import { CollectionConfig, FieldHook, CollectionBeforeChangeHook, CollectionAfterReadHook } from "payload/types";
import CostUnlocker from "../components/CostUnlocker";
import KardexAuditor from "../components/KardexAuditor";

const formatSlug: FieldHook = async ({ value, data }) => {
  // return formatted version of title if exists, else return unmodified value
  return data?.title?.replace(/[#_/. ]/g, "-").toLowerCase() ?? value;
};

// ID de la imagen por defecto
const DEFAULT_IMAGE_ID = "69302f9bc143c251c2b57b85";

// Hook para asignar imagen por defecto solo al crear productos sin imágenes
const assignDefaultImage: CollectionBeforeChangeHook = async ({ data, operation, req }) => {
  // Solo aplicar en operaciones de creación
  if (operation === "create") {
    // Si no tiene imágenes o el array está vacío, asignar imagen por defecto
    if (!data.images || !Array.isArray(data.images) || data.images.length === 0) {
      data.images = [
        {
          image: DEFAULT_IMAGE_ID,
        },
      ];
    }
  }
  // En actualizaciones, NO modificar las imágenes existentes
  // El usuario puede cambiar las imágenes libremente y no se sobrescribirán
  return data;
};

// Hook para copiar el porcentaje del impuesto dinámico al campo numérico tradicional
const syncTaxRate: CollectionBeforeChangeHook = async ({ data, req }) => {
  if (data.taxCategory) {
    try {
      const taxId = typeof data.taxCategory === 'object' ? data.taxCategory.id : data.taxCategory;
      const taxDoc = await req.payload.findByID({
        collection: 'taxes',
        id: taxId,
        depth: 0,
      });
      if (taxDoc && typeof taxDoc.rate === 'number') {
        data.tax = taxDoc.rate;
      }
    } catch (err) {
      console.error('Error al sincronizar tasa de impuesto', err);
    }
  }
  return data;
};

// Hook para calcular dinámicamente el stock virtual de los combos
const calculateComboStock: CollectionAfterReadHook = async ({ doc, req }) => {
  if (doc.isCombo && doc.comboProducts && Array.isArray(doc.comboProducts) && !req.headers?.['x-calculating-combo']) {
    try {
      req.headers = req.headers || {};
      req.headers['x-calculating-combo'] = 'true';

      let minStock = Infinity;
      let minReception = Infinity;
      let minShowroom = Infinity;
      let minDamaged = Infinity;
      let totalCost = 0;

      for (const item of doc.comboProducts) {
        const productRef = Array.isArray(item.product) ? item.product[0] : item.product;
        const componentId = typeof productRef === 'object' ? productRef?.id || productRef?._id : productRef;
        if (!componentId) continue;

        const comp = await req.payload.findByID({
          collection: 'productos',
          id: componentId,
          depth: 0,
        });

        if (comp) {
          const reqQty = Number(item.quantity) || 1;
          
          const mainAvailable = Math.floor((Number(comp.stockMain) || 0) / reqQty);
          if (mainAvailable < minStock) minStock = mainAvailable;

          const recAvailable = Math.floor((Number(comp.stockReception) || 0) / reqQty);
          if (recAvailable < minReception) minReception = recAvailable;

          const showAvailable = Math.floor((Number(comp.stockShowroom) || 0) / reqQty);
          if (showAvailable < minShowroom) minShowroom = showAvailable;

          const dmgAvailable = Math.floor((Number(comp.stockDamaged) || 0) / reqQty);
          if (dmgAvailable < minDamaged) minDamaged = dmgAvailable;

          totalCost += (Number(comp.lastPurchaseCost) || 0) * reqQty;
        }
      }

      delete req.headers['x-calculating-combo'];

      doc.stockMain = minStock === Infinity ? 0 : minStock;
      doc.stockReception = minReception === Infinity ? 0 : minReception;
      doc.stockShowroom = minShowroom === Infinity ? 0 : minShowroom;
      doc.stockDamaged = minDamaged === Infinity ? 0 : minDamaged;
      doc.quantity = doc.stockMain + doc.stockReception + doc.stockShowroom + doc.stockDamaged;
      doc.lastPurchaseCost = totalCost;

      if (totalCost > 0 && doc.price > 0) {
        doc.profitMargin = Math.round(((doc.price - totalCost) / totalCost) * 100 * 100) / 100;
      }
    } catch (err) {
      console.error('Error al calcular el stock virtual del combo:', err);
    }
  }
  return doc;
};

// Hook para calcular y guardar físicamente el stock virtual de los combos al crear/editar
const syncComboStockBeforeChange: CollectionBeforeChangeHook = async ({ data, req }) => {
  if (data.isCombo && data.comboProducts && Array.isArray(data.comboProducts)) {
    try {
      let minStock = Infinity;
      let minReception = Infinity;
      let minShowroom = Infinity;
      let minDamaged = Infinity;
      let totalCost = 0;

      for (const item of data.comboProducts) {
        const productRef = Array.isArray(item.product) ? item.product[0] : item.product;
        const componentId = typeof productRef === 'object' ? productRef?.id || productRef?._id : productRef;
        if (!componentId) continue;

        const comp = await req.payload.findByID({
          collection: 'productos',
          id: componentId,
          depth: 0,
        });

        if (comp) {
          const reqQty = Number(item.quantity) || 1;
          
          const mainAvailable = Math.floor((Number(comp.stockMain) || 0) / reqQty);
          if (mainAvailable < minStock) minStock = mainAvailable;

          const recAvailable = Math.floor((Number(comp.stockReception) || 0) / reqQty);
          if (recAvailable < minReception) minReception = recAvailable;

          const showAvailable = Math.floor((Number(comp.stockShowroom) || 0) / reqQty);
          if (showAvailable < minShowroom) minShowroom = showAvailable;

          const dmgAvailable = Math.floor((Number(comp.stockDamaged) || 0) / reqQty);
          if (dmgAvailable < minDamaged) minDamaged = dmgAvailable;

          totalCost += (Number(comp.lastPurchaseCost) || 0) * reqQty;
        }
      }

      data.stockMain = minStock === Infinity ? 0 : minStock;
      data.stockReception = minReception === Infinity ? 0 : minReception;
      data.stockShowroom = minShowroom === Infinity ? 0 : minShowroom;
      data.stockDamaged = minDamaged === Infinity ? 0 : minDamaged;
      data.quantity = data.stockMain + data.stockReception + data.stockShowroom + data.stockDamaged;
      data.lastPurchaseCost = totalCost;

      if (totalCost > 0 && data.price > 0) {
        data.profitMargin = Math.round(((data.price - totalCost) / totalCost) * 100 * 100) / 100;
      }
    } catch (err) {
      console.error('Error al sincronizar stock del combo en beforeChange:', err);
    }
  }
  return data;
};

// Example Collection - For reference only, this must be added to payload.config.ts to be used.
const Examples: CollectionConfig = {
  slug: "productos",
  access: {
    read: (): boolean => true, // Everyone can read Media
    update: ({ req: { user } }): boolean => user?.products?.update,
    create: ({ req: { user } }): boolean => user?.products?.create,
    delete: ({ req: { user } }): boolean => user?.products?.delete,
  },
  admin: {
    useAsTitle: "title",
    hidden: ({ user }: { user: any }) => !user?.menuConfig?.showInventory,
  },
 hooks: {
    beforeChange: [assignDefaultImage, syncTaxRate, syncComboStockBeforeChange],
    afterRead: [calculateComboStock],
    beforeOperation: [
      async ({ args, operation }) => {
        if (operation === 'read') {
          if (!args.sort || args.sort === '-featured,title' || args.sort === 'featured' || args.sort === 'title') {
            args.sort = '-featured,title';
          }
        }
        return args;
      }
    ]
  },
  fields: [
    {
      name: "title",
      label: "Titulo del producto",
      type: "text",
      required: true,
      index: true,
    },
    {
      name: "featured",
      label: "Producto destacado",
      type: "checkbox",
      required: false,
      defaultValue: false,
      index: true,
    },
    {
      name: "availableForApp",
      label: "Disponible en la App Móvil",
      type: "checkbox",
      required: false,
      defaultValue: false,
      index: true,
      admin: {
        position: "sidebar",
        description: "Marcar para que el producto se sincronice automáticamente en la aplicación móvil de los vendedores.",
      },
    },
    {
      name: "isCombo",
      label: "¿Es un Combo? (Agrupador virtual)",
      type: "checkbox",
      defaultValue: false,
      admin: {
        position: "sidebar",
      },
    },
    {
      name: "comboProducts",
      label: "Productos que componen el Combo",
      type: "array",
      admin: {
        condition: (data: any) => data?.isCombo === true,
      },
      fields: [
        {
          type: "row",
          fields: [
            {
              name: "product",
              label: "Producto",
              type: "relationship",
              relationTo: "productos",
              required: true,
              admin: {
                width: "70%",
              }
            },
            {
              name: "quantity",
              label: "Cantidad",
              type: "number",
              required: true,
              admin: {
                width: "30%",
              }
            }
          ]
        }
      ]
    },
    {
      name: "detal",
      label: "Venta al detal",
      type: "checkbox",
      defaultValue: false,
      admin: {
        position: "sidebar",
      },
    },
    {
      name: "sku",
      label: "SKU",
      type: "text",
      required: true,
      admin: {
        position: "sidebar",
      },
    },
    {
      name: "code",
      label: "Codigo interno",
      type: "text",
      required: true,
      admin: {
        position: "sidebar",
      },
    },
    {
      name: "slug",
      type: "text",
      unique: true,
      hooks: {
        beforeChange: [formatSlug],
      },
      admin: {
        readOnly: true,
      },
    },
    {
      name: "descripcion",
      label: "Descripción",
      type: "textarea",
      required: true,
    },
    {
      name: "commercialDescription",
      label: "Descripción Sugestiva (Comercial/Web)",
      type: "richText",
      required: false,
      admin: {
        description: "Texto enriquecido para la página del producto en la tienda.",
      }
    },
    {
      name: "searchTitle",
      type: "text",
      admin: {
        hidden: true, // Campo oculto para optimizar búsquedas
      },
      index: true,
      hooks: {
        beforeChange: [
          ({ data }) => {
            if (data?.title) return data.title.toLowerCase();
          }
        ]
      }
    },
    {
      name: "brand",
      label: "Marca / Fabricante",
      type: "relationship",
      relationTo: "brands",
      hasMany: false,
      admin: {
        position: 'sidebar',
      }
    },
    {
      name: "taxCategory",
      label: "Categoría de Impuesto (IVA)",
      type: "relationship",
      relationTo: "taxes",
      hasMany: false,
      required: false,
      admin: {
        position: 'sidebar',
        description: 'Seleccione la tarifa de impuesto aplicable al producto.',
      }
    },
    {
      name: "tax",
      label: "Impuesto (Heredado)",
      type: "number",
      defaultValue: 16,
      required: false,
      admin: {
        hidden: true,
      }
    },
    {
      name: "price",
      label: "Precio",
      type: "number",
      required: true,
    },
    {
      name: "sale_price",
      label: "Precio en oferta",
      type: "number",
      required: false,
    },
    {
      name: "isService",
      label: "¿Es un servicio? (No maneja inventario)",
      type: "checkbox",
      defaultValue: false,
      admin: {
        position: "sidebar",
        description: "Marcar si este producto es un servicio y no requiere control de stock.",
      },
    },
    {
      name: "stockMain",
      label: "Stock en Sala (Disponible)",
      type: "number",
      required: true,
      defaultValue: 0,
      access: { update: () => false },
      hooks: { beforeChange: [({ value }) => typeof value === 'number' ? Math.round(value * 10000) / 10000 : value] },
      admin: { readOnly: true, condition: (data: any) => !data.isService, position: "sidebar", description: "Disponibilidad inmediata para la venta." },
    },
    {
      name: "stockReception",
      label: "Stock en Recepción (Staging)",
      type: "number",
      required: true,
      defaultValue: 0,
      access: { update: () => false },
      hooks: { beforeChange: [({ value }) => typeof value === 'number' ? Math.round(value * 10000) / 10000 : value] },
      admin: { readOnly: true, condition: (data: any) => !data.isService, position: "sidebar", description: "Mercancía recibida físicamente, pendiente de factura administrativa." },
    },
    {
      name: "stockShowroom",
      label: "Stock en Showroom (Exhibición)",
      type: "number",
      required: true,
      defaultValue: 0,
      access: { update: () => false },
      hooks: { beforeChange: [({ value }) => typeof value === 'number' ? Math.round(value * 10000) / 10000 : value] },
      admin: { readOnly: true, condition: (data: any) => !data.isService, position: "sidebar", description: "Mercancía exhibida no disponible para la venta inmediata." },
    },
    {
      name: "stockDamaged",
      label: "Stock de Mermas/Daños",
      type: "number",
      required: true,
      defaultValue: 0,
      access: { update: () => false },
      hooks: { beforeChange: [({ value }) => typeof value === 'number' ? Math.round(value * 10000) / 10000 : value] },
      admin: { readOnly: true, condition: (data: any) => !data.isService, position: "sidebar", description: "Merma o mercancía dañada pendiente de desincorporación." },
    },
    {
      name: "quantity",
      label: "Total Físico en Bodega",
      type: "number",
      required: true,
      defaultValue: 0,
      access: {
        update: () => false, // Solo el Kardex (vía Model) podrá modificarlo.
      },
      hooks: {
        beforeChange: [
          ({ value }) => {
            if (typeof value === 'number') {
              return Math.round(value * 10000) / 10000;
            }
            return value;
          }
        ]
      },
      admin: {
        readOnly: true,
        condition: (data: any) => !data.isService, // Ocultar si es servicio
        description: "🚨 TOTAL GLOBAL: Sumatoria de todos los almacenes.",
      },
    },
    {
      name: "kardexSequence",
      type: "number",
      defaultValue: 0,
      admin: {
        hidden: true, // Internal field for sorting Kardex
      },
    },
    {
      name: "lastPurchaseCost",
      label: "Costo de Última Compra",
      type: "number",
      required: false,
      admin: {
        components: {
          Field: CostUnlocker,
        },
        description: "Actualizado automáticamente al completar una Compra al Proveedor.",
      },
    },
    {
      name: "profitMargin",
      label: "% de Utilidad (Margen)",
      type: "number",
      required: false,
      defaultValue: 0,
      admin: {
        description: "Porcentaje de ganancia sobre el costo. Se actualiza automáticamente en las compras.",
      },
    },
    {
      name: "kardexAuditor",
      type: "ui",
      admin: {
        components: {
          Field: KardexAuditor,
          Cell: () => null, // Hide cell in collections view list
        },
        position: "sidebar",
      },
    },
    {
      name: "unit",
      label: "Capacidad del Ítem (Cantidad Base)",
      type: "number",
      required: true,
      defaultValue: 1,
      admin: {
        description: "Capacidad o número de unidades atómicas del SKU (Ej: 1 para unidad suelta).",
      }
    },
    {
      name: "allowDecimals",
      label: "Producto por peso (permite decimales)",
      type: "checkbox",
      defaultValue: false,
      admin: {
        description: "Activa esta opción para productos que se venden por peso (ej: carnes, frutas, quesos). Permite cantidades con hasta 3 decimales.",
      },
    },
    {
      name: "unitLabel",
      label: "Etiqueta de unidad",
      type: "select",
      options: [
        { label: "Unidad(es)", value: "unidad" },
        { label: "Kilogramo(s)", value: "kg" },
        { label: "Gramo(s)", value: "gr" },
        { label: "Libra(s)", value: "lb" },
        { label: "Litro(s)", value: "lt" },
        { label: "Mililitro(s)", value: "ml" },
      ],
      defaultValue: "unidad",
      admin: {
        description: "Etiqueta que se muestra junto a la cantidad (ej: 1.5 kg)",
        condition: (data: any) => data.allowDecimals,
      },
    },
    {
      name: "weight",
      label: "Peso en Kilos (Kg)",
      type: "number",
      required: false,
      admin: {
        position: "sidebar",
        description: "Peso unitario del producto para el cálculo del total del pedido en el carrito.",
        step: 0.01,
      },
    },
    {
      name: "categories",
      label: "Categorias",
      type: "relationship",
      relationTo: "categorias",
      hasMany: true,
      admin: {
        position: "sidebar",
      },
    },
    {
      name: "tags",
      label: "Etiquetas",
      type: "relationship",
      relationTo: "etiquetas",
      hasMany: true,
      admin: {
        position: "sidebar",
      },
    },
    {
      name: "inventoryStatus",
      label: "Estatus de Catálogo",
      type: "select",
      options: [
        { label: "Activo", value: "active" },
        { label: "Inactivo", value: "inactive" },
        { label: "Descontinuado", value: "discontinued" },
      ],
      defaultValue: "active",
      admin: {
        position: "sidebar",
        description: "Visibilidad y disponibilidad gráfica del producto.",
      }
    },
    {
      name: "status",
      label: "Estado de la orden (Obsoleto)",
      type: "relationship",
      relationTo: "status-orders",
      hasMany: false,
      admin: {
        position: "sidebar",
        hidden: true,
      },
    },
    {
      name: "images",
      label: "Imagenes",
      type: "array",
      required: false,
      maxRows: 6,
      minRows: 0,
      fields: [
        {
          name: "image",
          label: "imagen",
          type: "upload",
          relationTo: "media",
          required: true,
        },
      ],
    },
    {
      name: "relatedProduct",
      label: "Producto relacionado",
      type: "relationship",
      relationTo: "productos",
      required: false,
      hasMany: true,
      admin: {
        position: "sidebar",
      },
    },
    // ========== AGRUPACIÓN UNIDAD/BULTO ==========
    {
      name: "showInCatalog",
      label: "Mostrar en catálogo",
      type: "checkbox",
      defaultValue: true,
      admin: {
        position: "sidebar",
        description: "Desmarcar si es producto bulto vinculado a otro",
      },
    },
    {
      name: "bultoVariant",
      label: "Origen (Variante Bulto vinculado)",
      type: "relationship",
      relationTo: "productos",
      required: false,
      hasMany: false,
      admin: {
        position: "sidebar",
        description: "Vincular al producto en presentación mayorista que da origen a esta unidad.",
      },
    },
    {
      name: "unitsPerBulto",
      label: "Capacidad del Origen (Unidades por bulto)",
      type: "number",
      required: false,
      admin: {
        position: "sidebar",
        description: "Cuántas unidades de estas trae el producto Origen (Ej: 20).",
      },
    },
    {
      name: "bultoLabel",
      label: "Etiqueta del bulto",
      type: "text",
      required: false,
      defaultValue: "Caja",
      admin: {
        position: "sidebar",
        description: "Ej: Caja, Bulto, Pack, etc.",
      },
    },
    // ========== RUBRO PARA FACTURACIÓN ==========
    {
      name: "rubro",
      label: "Rubro",
      type: "text",
      required: false,
      admin: {
        position: "sidebar",
        description: "Rubro para clasificación de facturación (ej: viveres, licores, huevos)",
      },
    },
    // ========== PROVEEDOR PRINCIPAL ==========
    {
      name: "supplier",
      label: "Proveedores",
      type: "relationship",
      relationTo: "proveedores",
      required: false,
      hasMany: true,
      admin: {
        position: "sidebar",
        description: "Proveedores que surten este producto (usado para sugeridos de compra).",
      },
    },
    // ========== LOGISTICA E INVENTARIO EXTRA ==========
    {
      name: "isConsignment",
      label: "Producto a Consignación",
      type: "checkbox",
      defaultValue: false,
      admin: {
        position: "sidebar",
        description: "Marcamos si el inventario pertenece a un tercero y se liquida post-venta.",
      }
    },
    {
      name: "perishable",
      label: "Producto Perecedero",
      type: "checkbox",
      defaultValue: false,
      admin: {
        position: "sidebar",
      }
    },
    {
      name: "shelfLifeDays",
      label: "Vida Útil Estimada (Días)",
      type: "number",
      admin: {
        position: "sidebar",
        condition: (data) => data.perishable === true,
        description: "Días estándar antes de su expiración para cálculos predeterminados.",
      }
    },
    {
      name: "warehouseLocation",
      label: "Ubicación en Almacén",
      type: "text",
      admin: {
        position: "sidebar",
        description: "Ej: Pasillo 3, Estante B2. Ayuda a organizar la ruta de picking.",
      }
    },
    {
      type: 'row',
      fields: [
        { name: "minReorderPoint", label: "Stock Mínimo (Alerta)", type: "number", admin: { width: '33%' } },
        { name: "maxReorderPoint", label: "Stock Máximo", type: "number", admin: { width: '33%' } },
        { name: "optimalReorderPoint", label: "Stock Óptimo (Reposición)", type: "number", admin: { width: '33%' } }
      ]
    },
    // ========== REGULATORIO Y LEGAL ==========
    {
      type: 'row',
      fields: [
        {
          name: "cpe",
          label: "C.P.E. (Control de Producto Envasado)",
          type: "text",
          admin: {
            width: '50%',
            description: "Código CPE emitido por SENCAMER para productos envasados.",
          }
        },
        {
          name: "sanitaryPermit",
          label: "Permiso Sanitario",
          type: "text",
          admin: {
            width: '50%',
            description: "Número de registro sanitario del producto.",
          }
        }
      ]
    },
    {
      name: "barcodes",
      label: "Códigos de Barras Secundarios (UPC / EAN)",
      type: "array",
      fields: [
        { name: "code", label: "Código de Barras", type: "text", required: true }
      ],
      admin: {
        description: "Registra códigos comerciales de barra alternativos impresos en el empaque.",
      }
    }
  ],
};

export default Examples;
