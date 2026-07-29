import { CollectionAfterChangeHook, CollectionConfig, Field } from "payload/types";
import { NewUser } from "../graphics/emails/new-user";
import payload from "payload";
import { ForgotPassword } from "../graphics/emails/forgot";
import { crudAccess, userIsSuperAdmin, canEnterAdminPanel, anyOf, isOwnUser, can, RBAC_ENABLED } from "../access";

const afterChangeHook: CollectionAfterChangeHook = async ({
  doc, // full document data
  req, // full express request
  previousDoc, // document data before updating the collection
  operation, // name of the operation ie. 'create', 'update'
}) => {
  if (operation == "create") {
    payload.sendEmail({
      to: doc.email,
      subject: "Bienvenido a Inversiones Loan",
      from: "non-reply@inverloan.com",
      html: NewUser(doc.name),
    });
  }
};

// Cuando el usuario cambia SU PROPIA contraseña, se levanta la obligación de cambiarla.
// (Un reset hecho por otro admin apunta a otro id → no limpia el flag, lo deja en true.)
const clearMustChangeOnSelfPassword: any = ({ data, req, operation, originalDoc }: any) => {
  if (operation === "update" && data?.password && req?.user && String(req.user.id) === String(originalDoc?.id)) {
    data.mustChangePassword = false;
  }
  return data;
};

// ========== Permisos previos a RBAC ==========
// Mientras RBAC va apagado, el gateo real lo hacen estos flags por-admin (ver
// access/legacy.ts). Los valores YA están en Mongo; hay que declarar el schema para que
// Payload los devuelva en `req.user` (Mongoose no entrega paths fuera del schema).
// Al activar RBAC estos campos dejan de leerse y se pueden borrar.
const LEGACY_PERMISSION_GROUPS: { name: string; label: string }[] = [
  { name: "products", label: "Productos" },
  { name: "pages", label: "Páginas" },
  { name: "categories", label: "Categorías" },
  { name: "orders", label: "Órdenes" },
  { name: "tags", label: "Etiquetas" },
  { name: "users", label: "Usuarios y administradores" },
  { name: "addresses", label: "Direcciones" },
  { name: "payments", label: "Medios de pago" },
  { name: "statusOrders", label: "Estados de orden" },
  { name: "exchange", label: "Tasa de cambio" },
  { name: "invoices", label: "Facturas" },
];

const legacyPermissionFields: Field[] = [
  {
    type: "group",
    name: "menuConfig",
    label: "Acceso a Colecciones (Menú)",
    admin: {
      condition: () => !RBAC_ENABLED,
      description: "Módulos que este administrador ve en la barra lateral.",
    },
    fields: (["showInventory", "showSales", "showPurchasing", "showFinance", "showAI", "showUtils", "showAdmin"] as const).map(
      (name): Field => ({ name, type: "checkbox", defaultValue: true })
    ),
  },
  ...LEGACY_PERMISSION_GROUPS.map(
    ({ name, label }): Field => ({
      type: "group",
      name,
      label,
      admin: { condition: () => !RBAC_ENABLED },
      fields: [
        {
          type: "row",
          fields: (["create", "read", "update", "delete"] as const).map(
            (op): Field => ({ name: op, type: "checkbox", admin: { width: "25%" } })
          ),
        },
      ],
    })
  ),
];

const Admins: CollectionConfig = {
  slug: "admins",
  auth: {
    useAPIKey: true,
    forgotPassword: {
      generateEmailHTML: ({ req, token, user }) =>
        ForgotPassword({ req, token, user }),
      generateEmailSubject: ({ req, token, user }) =>
        `Hola! ${user.name}, cambia aqui tu contraseña`,
    },
  },
  admin: {
    useAsTitle: "email",
  },
  // update: además del permiso admin, cada quien puede editar su propio registro
  // (necesario para cambiar su contraseña, incluso con mustChangePassword activo).
  access: { ...crudAccess("system"), update: anyOf(isOwnUser, can("system", "update")), admin: canEnterAdminPanel as any },
  hooks: {
    beforeChange: [clearMustChangeOnSelfPassword],
    afterChange: [afterChangeHook],
  },
  fields: [
    // Email added by default
    // Add more fields as needed
    {
      name: "name",
      type: "text",
      label: "Nombre",
      defaultValue: " ",
      required: true,
    },
    {
      name: "role",
      type: "relationship",
      relationTo: "roles",
      label: "Rol de acceso",
      // NO required mientras RBAC_ENABLED sea false: los admins existentes no tienen
      // rol y un campo obligatorio rompería cualquier update sobre ellos (incluido el
      // cambio de contraseña). Volver a required al activar RBAC. Ver access/index.ts.
      required: RBAC_ENABLED,
      admin: {
        description:
          "Define qué puede ver y hacer este administrador en el panel.",
        condition: () => RBAC_ENABLED,
      },
      // Solo un super-admin puede cambiar roles — evita auto-escalada de privilegios.
      access: {
        update: async ({ req }) => userIsSuperAdmin(req?.user),
      },
    },
    {
      name: "mustChangePassword",
      type: "checkbox",
      label: "Debe cambiar contraseña al iniciar sesión",
      defaultValue: false,
      admin: {
        position: "sidebar",
        description:
          "Si está activo, el usuario no puede operar hasta cambiar su contraseña temporal.",
      },
    },
    ...legacyPermissionFields,
  ],
};

export default Admins;
