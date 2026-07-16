import { CollectionConfig } from "payload/types";

const Settings: CollectionConfig = {
  slug: "settings",
  labels: { 
    singular: "Configuración", 
    plural: "Configuraciones" 
  },
  admin: {
    useAsTitle: "name",
    description: "Configuración general de la tienda",
    hidden: ({ user }: { user: any }) => !user?.menuConfig?.showAdmin,
  },
  access: {
    read: (): boolean => {
      // Permitir lectura pública de configuraciones (necesario para el frontend)
      return true;
    },
    update: ({ req: { user } }): boolean => {
      // Solo admins pueden actualizar configuraciones
      if (!user) return false;
      return user?.collection === 'admins';
    },
    create: ({ req: { user } }): boolean => {
      // Solo admins pueden crear configuraciones
      if (!user) return false;
      return user?.collection === 'admins';
    },
    delete: ({ req: { user } }): boolean => {
      // Solo admins pueden eliminar configuraciones
      if (!user) return false;
      return user?.collection === 'admins';
    },
  },
  fields: [
    {
      name: "name",
      label: "Nombre de la configuración",
      type: "text",
      required: true,
      defaultValue: "Configuración Principal",
    },
    {
      type: "group",
      name: "store",
      label: "Información de la Tienda",
      fields: [
        {
          name: "storeName",
          label: "Nombre de la tienda",
          type: "text",
          required: true,
          defaultValue: "Inversiones Loan",
        },
        {
          name: "storeDescription",
          label: "Descripción de la tienda",
          type: "textarea",
        },
        {
          name: "storeLogo",
          label: "Logo de la tienda",
          type: "upload",
          relationTo: "media",
        },
        {
          name: "storeEmail",
          label: "Email de contacto",
          type: "email",
        },
        {
          name: "storePhone",
          label: "Teléfono de contacto",
          type: "text",
        },
        {
          name: "storeAddress",
          label: "Dirección de la tienda",
          type: "textarea",
        },
        {
          name: "storeHours",
          label: "Horarios de atención",
          type: "text",
          defaultValue: "Lunes a Viernes: 8:00 AM - 6:00 PM",
        },
      ],
    },
    {
      type: "group",
      name: "taxes",
      label: "Configuración de Impuestos",
      fields: [
        {
          name: "defaultTax",
          label: "Impuesto por defecto (%)",
          type: "number",
          defaultValue: 16,
          admin: {
            description: "Porcentaje de IVA que se aplicará por defecto a los productos",
          },
        },
        {
          name: "taxIncluded",
          label: "Impuesto incluido en precios",
          type: "checkbox",
          defaultValue: true,
          admin: {
            description: "Si está marcado, los precios mostrados ya incluyen el impuesto",
          },
        },
        {
          name: "showTaxInCart",
          label: "Mostrar impuesto en carrito",
          type: "checkbox",
          defaultValue: true,
        },
        {
          name: "showTaxIncludedBadge",
          label: "Mostrar badge 'IVA incluido' en productos",
          type: "checkbox",
          defaultValue: true,
          admin: {
            description: "Si está activo, se mostrará el badge 'IVA incluido' en la página de producto individual cuando taxIncluded esté activo",
          },
        },
      ],
    },
    {
      type: "group",
      name: "shipping",
      label: "Configuración de Envíos",
      fields: [
        {
          name: "enableShipping",
          label: "Habilitar envíos",
          type: "checkbox",
          defaultValue: true,
        },
        {
          name: "defaultShippingCost",
          label: "Costo de envío por defecto (USD)",
          type: "number",
          defaultValue: 0,
        },
        {
          name: "freeShippingThreshold",
          label: "Monto mínimo para envío gratis (USD)",
          type: "number",
          defaultValue: 0,
          admin: {
            description: "Si el pedido supera este monto, el envío será gratis",
          },
        },
        {
          name: "enableDonation",
          label: "Habilitar opción de Donación",
          type: "checkbox",
          defaultValue: false,
        },
        {
          name: "donationText",
          label: "Texto para opción de Donación",
          type: "text",
          defaultValue: "Pedido para Donación / Enviar a Centro de Acopio",
          admin: {
            condition: (data) => data?.shipping?.enableDonation,
          },
        },
        {
          name: "donationDescription",
          label: "Descripción para opción de Donación",
          type: "text",
          defaultValue: "El pedido será enviado al centro de acopio.",
          admin: {
            condition: (data) => data?.shipping?.enableDonation,
          },
        },
        {
          name: "shippingMethods",
          label: "Métodos de envío disponibles",
          type: "array",
          fields: [
            {
              name: "name",
              label: "Nombre del método",
              type: "text",
              required: true,
            },
            {
              name: "cost",
              label: "Costo (USD)",
              type: "number",
              required: true,
            },
            {
              name: "estimatedDays",
              label: "Días estimados de entrega",
              type: "number",
            },
            {
              name: "isActive",
              label: "Activo",
              type: "checkbox",
              defaultValue: true,
            },
          ],
        },
      ],
    },
    {
      type: "group",
      name: "inventory",
      label: "Configuración de Inventario",
      fields: [
        {
          name: "lowStockThreshold",
          label: "Umbral de stock bajo",
          type: "number",
          defaultValue: 10,
          admin: {
            description: "Cantidad mínima para considerar un producto con stock bajo",
          },
        },
        {
          name: "allowBackorders",
          label: "Permitir pedidos sin stock",
          type: "checkbox",
          defaultValue: false,
          admin: {
            description: "Si está marcado, los clientes pueden comprar productos sin stock",
          },
        },
        {
          name: "showStockInCatalog",
          label: "Mostrar stock en catálogo",
          type: "checkbox",
          defaultValue: true,
        },
        {
          name: "hideOutOfStock",
          label: "Ocultar productos sin stock",
          type: "checkbox",
          defaultValue: false,
        },
      ],
    },
    {
      type: "group",
      name: "orders",
      label: "Configuración de Pedidos",
      fields: [
        {
          name: "orderPrefix",
          label: "Prefijo para números de orden",
          type: "text",
          defaultValue: "ORD",
          admin: {
            description: "Prefijo que se usará antes del número de orden (ej: ORD-001)",
          },
        },
        {
          name: "autoGenerateOrderNumber",
          label: "Generar número de orden automáticamente",
          type: "checkbox",
          defaultValue: true,
        },
        {
          name: "requireVendorSelection",
          label: "Requerir selección de vendedor en checkout",
          type: "checkbox",
          defaultValue: true,
        },
        {
          name: "defaultOrderStatus",
          label: "Estado por defecto de nuevas órdenes",
          type: "relationship",
          relationTo: "status-orders",
        },
        {
          name: "sendOrderConfirmationEmail",
          label: "Enviar email de confirmación de pedido",
          type: "checkbox",
          defaultValue: true,
        },
      ],
    },
    {
      type: "group",
      name: "payments",
      label: "Configuración de Pagos",
      fields: [
        {
          name: "defaultPaymentGateway",
          label: "Pasarela de pago por defecto",
          type: "relationship",
          relationTo: "paymentsGateway",
        },
        {
          name: "enableCashOnDelivery",
          label: "Habilitar pago contra entrega",
          type: "checkbox",
          defaultValue: true,
        },
        {
          name: "enableBankTransfer",
          label: "Habilitar transferencia bancaria",
          type: "checkbox",
          defaultValue: true,
        },
        {
          name: "paymentInstructions",
          label: "Instrucciones de pago",
          type: "textarea",
          admin: {
            description: "Instrucciones que se mostrarán a los clientes sobre cómo realizar el pago",
          },
        },
      ],
    },
    {
      type: "group",
      name: "currency",
      label: "Configuración de Moneda",
      fields: [
        {
          name: "defaultCurrency",
          label: "Moneda por defecto",
          type: "select",
          options: [
            { label: "USD - Dólar", value: "USD" },
            { label: "VES - Bolívar", value: "VES" },
            { label: "EUR - Euro", value: "EUR" },
          ],
          defaultValue: "USD",
        },
        {
          name: "currencySymbol",
          label: "Símbolo de moneda",
          type: "text",
          defaultValue: "$",
        },
        {
          name: "currencyPosition",
          label: "Posición del símbolo",
          type: "select",
          options: [
            { label: "Antes del precio ($100)", value: "before" },
            { label: "Después del precio (100$)", value: "after" },
          ],
          defaultValue: "before",
        },
        {
          name: "useExchangeRate",
          label: "Usar tasa de cambio",
          type: "checkbox",
          defaultValue: true,
          admin: {
            description: "Si está marcado, se usará la tasa de cambio activa para conversiones",
          },
        },
      ],
    },
    {
      type: "group",
      name: "notifications",
      label: "Configuración de Notificaciones",
      fields: [
        {
          name: "adminEmail",
          label: "Email del administrador",
          type: "email",
          admin: {
            description: "Email donde se enviarán notificaciones de nuevos pedidos",
          },
        },
        {
          name: "notifyNewOrders",
          label: "Notificar nuevos pedidos",
          type: "checkbox",
          defaultValue: true,
        },
        {
          name: "notifyLowStock",
          label: "Notificar stock bajo",
          type: "checkbox",
          defaultValue: true,
        },
        {
          name: "notifyOrderStatusChange",
          label: "Notificar cambios de estado de pedido",
          type: "checkbox",
          defaultValue: true,
        },
      ],
    },
    {
      type: "group",
      name: "ui",
      label: "Configuración de Interfaz",
      fields: [
        {
          name: "primaryColor",
          label: "Color primario (tienda y botones)",
          type: "text",
          defaultValue: "#0241b2",
          admin: {
            description: "Color principal del tema (hexadecimal, ej: #0241b2)",
          },
        },
        {
          name: "primaryColorHover",
          label: "Color primario Hover (botones y enlaces)",
          type: "text",
          defaultValue: "#013083",
          admin: {
            description: "Color primario en estado activo/hover (hexadecimal, ej: #013083)",
          },
        },
        {
          name: "secondaryColor",
          label: "Color secundario (acentos)",
          type: "text",
          defaultValue: "#10B981",
          admin: {
            description: "Color de acento para etiquetas de oferta o estados (hexadecimal, ej: #10B981)",
          },
        },
        {
          name: "headerBgColor",
          label: "Color de fondo del Header",
          type: "text",
          defaultValue: "#013fb8",
          admin: {
            description: "Color del fondo de la cabecera (hexadecimal, ej: #013fb8)",
          },
        },
        {
          name: "headerTextColor",
          label: "Color de texto del Header",
          type: "text",
          defaultValue: "#ffffff",
          admin: {
            description: "Color del texto en la cabecera (hexadecimal, ej: #ffffff)",
          },
        },
        {
          name: "footerBgColor",
          label: "Color de fondo del Footer",
          type: "text",
          defaultValue: "#1f2937",
          admin: {
            description: "Color de fondo del pie de página (hexadecimal, ej: #1f2937)",
          },
        },
        {
          name: "borderRadius",
          label: "Redondeado de bordes (Botones y Tarjetas)",
          type: "select",
          options: [
            { label: "Sin redondeado (0px)", value: "0px" },
            { label: "Pequeño (4px)", value: "4px" },
            { label: "Medio - Estándar (6px)", value: "6px" },
            { label: "Grande (8px)", value: "8px" },
            { label: "Extra Grande (12px)", value: "12px" },
            { label: "Redondo Completo (9999px)", value: "9999px" },
          ],
          defaultValue: "6px",
        },
        {
          name: "productsPerPage",
          label: "Productos por página",
          type: "number",
          defaultValue: 30,
        },
        {
          name: "enableWishlist",
          label: "Habilitar lista de deseos",
          type: "checkbox",
          defaultValue: true,
        },
        {
          name: "enableProductReviews",
          label: "Habilitar reseñas de productos",
          type: "checkbox",
          defaultValue: false,
        },
        {
          name: "maintenanceMode",
          label: "Modo mantenimiento",
          type: "checkbox",
          defaultValue: false,
          admin: {
            description: "Si está activo, solo los administradores pueden acceder al sitio",
          },
        },
        {
          name: "maintenanceMessage",
          label: "Mensaje de mantenimiento",
          type: "textarea",
          defaultValue: "Estamos realizando mantenimiento. Volveremos pronto.",
        },
      ],
    },
    {
      type: "group",
      name: "registration",
      label: "Configuración de Registro",
      fields: [
        {
          name: "allowGuestCheckout",
          label: "Permitir checkout como invitado",
          type: "checkbox",
          defaultValue: false,
        },
        {
          name: "requireEmailVerification",
          label: "Requerir verificación de email",
          type: "checkbox",
          defaultValue: false,
        },
        {
          name: "autoCreateAddress",
          label: "Crear dirección automáticamente al registrar",
          type: "checkbox",
          defaultValue: true,
        },
        {
          name: "autoCreateInvoice",
          label: "Crear datos de facturación automáticamente al registrar",
          type: "checkbox",
          defaultValue: true,
        },
      ],
    },
    {
      name: "isActive",
      label: "Configuración activa",
      type: "checkbox",
      defaultValue: true,
      admin: {
        description: "Solo una configuración debe estar activa a la vez",
      },
    },
  ],
};

export default Settings;

