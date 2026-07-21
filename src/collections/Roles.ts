import { CollectionConfig, Field } from "payload/types";
import { RESOURCES, isSuperAdmin, can, invalidateRoleCache } from "../access";

const RESOURCE_LABELS: Record<string, string> = {
  catalog: "📦 Catálogo (Productos, Categorías, Marcas, Etiquetas, Banners, Páginas)",
  sales: "💰 Ventas (Órdenes, Estados, Cupones, Facturas, Tasa, Medios de pago)",
  inventory: "🏭 Inventario (Lotes, Movimientos, Ajustes, Traslados, Transformaciones)",
  purchasing: "🛒 Compras (Proveedores, O.C., Compras, Recepciones)",
  finance: "💵 Finanzas (CxP, CxC, Pagos, Retenciones, Anticipos, Notas de crédito)",
  customers: "👥 Clientes (Usuarios, Direcciones)",
  admin: "⚙️ Administración (Admins, Vendedores, Supervisores, Settings, Roles)",
  media: "🖼️ Multimedia",
  reports: "📊 Reportes",
  tools: "🛠️ Herramientas (Imports, Fixes, Lotes, Picking)",
};

// Un grupo de checkboxes CRUD por recurso — Payload autogenera la UI de matriz.
const permissionFields: Field[] = RESOURCES.map(
  (resource): Field => ({
    type: "group",
    name: resource,
    label: RESOURCE_LABELS[resource] ?? resource,
    fields: [
      {
        type: "row",
        fields: (["create", "read", "update", "delete"] as const).map(
          (op): Field => ({
            type: "checkbox",
            name: op,
            label:
              op === "create"
                ? "Crear"
                : op === "read"
                ? "Leer"
                : op === "update"
                ? "Actualizar"
                : "Eliminar",
            defaultValue: false, // defaults seguros: rol nuevo = sin permisos
            admin: { width: "25%" },
          })
        ),
      },
    ],
  })
);

const MENU_FLAGS: Array<{ name: string; label: string }> = [
  { name: "showInventory", label: "📦 Inventario" },
  { name: "showSales", label: "💰 Ventas" },
  { name: "showPurchasing", label: "🛒 Compras" },
  { name: "showFinance", label: "💵 Finanzas" },
  { name: "showAI", label: "🤖 Agente IA" },
  { name: "showUtils", label: "🛠️ Utilidades" },
  { name: "showAdmin", label: "⚙️ Configuración" },
];

const Roles: CollectionConfig = {
  slug: "roles",
  labels: { singular: "Rol", plural: "Roles" },
  admin: {
    useAsTitle: "name",
    group: "Administración",
    description:
      "Roles de acceso del panel. Los permisos aplican a los administradores que tengan asignado el rol.",
  },
  access: {
    // Solo super-admin gestiona roles; cualquier admin puede leerlos
    // (necesario para mostrar el rol asignado en el panel).
    read: can("system", "read"),
    create: isSuperAdmin,
    update: isSuperAdmin,
    delete: isSuperAdmin,
  },
  hooks: {
    afterChange: [
      ({ doc }) => {
        invalidateRoleCache(doc?.id ? String(doc.id) : undefined);
      },
    ],
    afterDelete: [
      ({ id }) => {
        invalidateRoleCache(id ? String(id) : undefined);
      },
    ],
  },
  fields: [
    {
      name: "name",
      type: "text",
      label: "Nombre del rol",
      required: true,
      unique: true,
    },
    {
      name: "description",
      type: "textarea",
      label: "Descripción",
    },
    {
      name: "isSuperAdmin",
      type: "checkbox",
      label: "⭐ Super administrador (acceso total, ignora la matriz de permisos)",
      defaultValue: false,
    },
    {
      name: "canAccessAdminPanel",
      type: "checkbox",
      label: "Puede entrar al panel de administración",
      defaultValue: true,
    },
    {
      type: "group",
      name: "menuVisibility",
      label: "Visibilidad de menú (solo cosmético — el acceso real lo da la matriz)",
      fields: MENU_FLAGS.map(
        (f): Field => ({
          type: "checkbox",
          name: f.name,
          label: f.label,
          defaultValue: true,
        })
      ),
    },
    {
      type: "group",
      name: "permissions",
      label: "Matriz de permisos",
      fields: permissionFields,
    },
  ],
};

export default Roles;
