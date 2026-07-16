import { CollectionConfig } from "payload/types";
import payload from "payload";

// Hook: al crear un cupón de referido, generar código único automáticamente
const beforeChangeCouponHook = async ({ data, operation }: any) => {
  if (operation === "create" && data.type === "referral" && !data.code) {
    // Si no vino código, generar uno basado en el tipo y timestamp
    data.code = `REF-${Date.now().toString(36).toUpperCase()}`;
  }
  return data;
};

const Coupons: CollectionConfig = {
  slug: "cupones",
  access: {
    read: (): boolean => true, // Todos pueden leer (para validar en checkout)
    create: ({ req: { user } }): boolean => !!user,
    update: ({ req: { user } }): boolean => !!user,
    delete: ({ req: { user } }): boolean => !!user,
  },
  admin: {
    useAsTitle: "code",
    defaultColumns: ["code", "type", "value", "usedCount", "isActive", "expiresAt"],
    hidden: ({ user }: { user: any }) => !user?.menuConfig?.showUtils,
  },
  hooks: {
    beforeChange: [beforeChangeCouponHook],
  },
  fields: [
    {
      name: "code",
      label: "Código del Cupón",
      type: "text",
      required: true,
      unique: true,
      admin: {
        description: "Código que el cliente ingresará. Ej: VERANO25, REF-DANIEL-001",
      },
    },
    {
      name: "description",
      label: "Descripción interna",
      type: "text",
      required: false,
      admin: {
        description: "Descripción para identificar el cupón en el panel admin",
      },
    },
    {
      name: "type",
      label: "Tipo de Cupón",
      type: "select",
      required: true,
      options: [
        { label: "Porcentaje de descuento (%)", value: "percentage" },
        { label: "Monto fijo de descuento ($)", value: "fixed" },
        { label: "Producto gratis", value: "product" },
        { label: "Referido (acumula crédito para el dueño)", value: "referral" },
        { label: "Progresivo (escalonado por monto)", value: "progressive" },
      ],
    },
    {
      name: "value",
      label: "Valor del descuento",
      type: "number",
      required: false,
      admin: {
        description: "Para percentage: ingresa el % (ej: 10 para 10%). Para fixed: ingresa el $ (ej: 5 para $5.00). Para referral: ingresa el % que acumula el dueño por cada uso.",
        condition: (data: any) => data.type !== "product",
      },
    },
    {
      name: "freeProduct",
      label: "Producto gratuito a agregar",
      type: "relationship",
      relationTo: "productos",
      hasMany: false,
      required: false,
      admin: {
        description: "El producto que se agrega gratis al carrito cuando se aplica este cupón",
        condition: (data: any) => data.type === "product",
      },
    },
    // CONDICIONES DE ACTIVACIÓN
    {
      name: "conditions",
      label: "Condiciones de activación",
      type: "group",
      fields: [
        {
          name: "minSubtotal",
          label: "Subtotal mínimo ($)",
          type: "number",
          required: false,
          admin: { description: "El cupón solo aplica si el subtotal del carrito es >= este valor" },
        },
        {
          name: "minWeight",
          label: "Peso mínimo del pedido (kg)",
          type: "number",
          required: false,
        },
        {
          name: "minQuantity",
          label: "Cantidad mínima de productos",
          type: "number",
          required: false,
        },
        {
          name: "requiredProducts",
          label: "Productos requeridos en el carrito",
          type: "relationship",
          relationTo: "productos",
          hasMany: true,
          required: false,
          admin: { description: "El cupón solo aplica si TODOS estos productos están en el carrito" },
        },
        {
          name: "applicableProducts",
          label: "Aplicar descuento solo a estos productos",
          type: "relationship",
          relationTo: "productos",
          hasMany: true,
          required: false,
          admin: { description: "Si se especifica, el descuento aplica solo sobre estos productos. Si está vacío, aplica sobre todo el carrito." },
        },
        {
          name: "excludeSaleItems",
          label: "Excluir productos en oferta",
          type: "checkbox",
          defaultValue: false,
        },
        {
          name: "firstOrderOnly",
          label: "Solo primer pedido del cliente",
          type: "checkbox",
          defaultValue: false,
        },
        {
          name: "allowedUsers",
          label: "Restringir a usuarios específicos",
          type: "relationship",
          relationTo: "users",
          hasMany: true,
          required: false,
          admin: { description: "Si se especifica, solo estos usuarios pueden usar el cupón" },
        },
      ],
    },
    // CONTROL DE USO
    {
      name: "maxUses",
      label: "Usos máximos totales",
      type: "number",
      required: false,
      admin: {
        position: "sidebar",
        description: "Dejar vacío para usos ilimitados",
      },
    },
    {
      name: "maxUsesPerUser",
      label: "Usos máximos por usuario",
      type: "number",
      required: false,
      defaultValue: 1,
      admin: {
        position: "sidebar",
      },
    },
    {
      name: "usedCount",
      label: "Veces utilizado",
      type: "number",
      defaultValue: 0,
      required: false,
      admin: {
        position: "sidebar",
        readOnly: true,
        description: "Se incrementa automáticamente en cada uso",
      },
    },
    {
      name: "expiresAt",
      label: "Fecha de expiración",
      type: "date",
      required: false,
      admin: {
        position: "sidebar",
        description: "Dejar vacío para que nunca expire",
        date: { pickerAppearance: "dayAndTime" },
      },
    },
    {
      name: "isActive",
      label: "Activo",
      type: "checkbox",
      defaultValue: true,
      required: true,
      admin: { position: "sidebar" },
    },
    {
      name: "isStackable",
      label: "Combinable con otros cupones",
      type: "checkbox",
      defaultValue: false,
      admin: {
        position: "sidebar",
        description: "Si está marcado, puede acumularse con otros cupones activos",
      },
    },
    // CONFIG DE REFERIDO / PROGRESIVO
    {
      name: "referralConfig",
      label: "Configuración de Referido",
      type: "group",
      admin: {
        condition: (data: any) => data.type === "referral",
        description: "Configuración para cupones de tipo referido",
      },
      fields: [
        {
          name: "ownerId",
          label: "Cliente dueño de este código de referido",
          type: "relationship",
          relationTo: "users",
          hasMany: false,
          required: false,
        },
        {
          name: "userDiscountPercentage",
          label: "% de descuento para el cliente que usa el cupón",
          type: "number",
          required: false,
          admin: { description: "Ej: 5 → el cliente que ingresa el código recibe un 5% de descuento en su compra" },
        },
        {
          name: "rewardPercentage",
          label: "% que acumula EL DUEÑO del cupón por cada uso",
          type: "number",
          required: false,
          admin: { description: "Ej: 3 → el dueño acumula un 3% del valor de cada pedido referido como crédito" },
        },
        {
          name: "accumulatedCredit",
          label: "Crédito acumulado hasta ahora ($)",
          type: "number",
          defaultValue: 0,
          admin: {
            readOnly: true,
            description: "Se incrementa automáticamente al usarse el cupón",
          },
        },
        {
          name: "creditThreshold",
          label: "Umbral para generar cupón de premio ($)",
          type: "number",
          required: false,
          admin: { description: "Cuando el crédito acumulado supera este monto, se genera un cupón exclusivo para el dueño" },
        },
        {
          name: "generatedRewardCode",
          label: "Cupón de premio generado para el dueño",
          type: "text",
          required: false,
          admin: {
            readOnly: true,
            description: "Se genera automáticamente cuando se alcanza el umbral de crédito",
          },
        },
      ],
    },
    {
      name: "progressiveConfig",
      label: "Configuración Progresiva",
      type: "array",
      admin: {
        condition: (data: any) => data.type === "progressive",
        description: "Define los niveles de descuento escalonados",
      },
      fields: [
        {
          name: "minSubtotal",
          label: "Desde subtotal ($)",
          type: "number",
          required: true,
        },
        {
          name: "discountPercentage",
          label: "Descuento (%)",
          type: "number",
          required: true,
        },
      ],
    },
  ],
};

export default Coupons;
