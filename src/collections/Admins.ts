import { CollectionAfterChangeHook, CollectionConfig } from "payload/types";
import { NewUser } from "../graphics/emails/new-user";
import payload from "payload";
import { ForgotPassword } from "../graphics/emails/forgot";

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
    hidden: ({ user }: { user: any }) => user?.menuConfig?.showAdmin === false,
  },
  access: {
    read: ({ req: { user } }): boolean => user?.users.read,
    update: ({ req: { user } }): boolean => user?.users.update,
    create: ({ req: { user } }): boolean => user?.users.create,
    delete: ({ req: { user } }): boolean => user?.users.delete,
  },
  hooks: {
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
    // ========== CONTROL DE VISIBILIDAD DE MENÚ (MENÚ DE NAVEGACIÓN) ==========
    {
      type: "group",
      name: "menuConfig",
      label: "Acceso a Colecciones (Menú)",
      admin: {
        description: "🚨 Marca los módulos que este administrador podrá ver en la barra lateral izquierda.",
      },
      fields: [
        {
          type: "row",
          fields: [
            {
              name: "showInventory",
              type: "checkbox",
              label: "📦 Inventario (Productos, Categorías, Almacenes)",
              defaultValue: true,
              admin: { width: "50%" },
            },
            {
              name: "showSales",
              type: "checkbox",
              label: "💰 Ventas (Órdenes, Clientes, Facturas)",
              defaultValue: true,
              admin: { width: "50%" },
            },
          ],
        },
        {
          type: "row",
          fields: [
            {
              name: "showPurchasing",
              type: "checkbox",
              label: "🛒 Compras (Proveedores, Compras, O.C.)",
              defaultValue: true,
              admin: { width: "50%" },
            },
            {
              name: "showFinance",
              type: "checkbox",
              label: "💵 Finanzas (Pagos, CxP, Tasa de Cambio)",
              defaultValue: true,
              admin: { width: "50%" },
            },
          ],
        },
        {
          type: "row",
          fields: [
            {
              name: "showAI",
              type: "checkbox",
              label: "🤖 Agente IA e Inteligencia",
              defaultValue: true,
              admin: { width: "50%" },
            },
            {
              name: "showUtils",
              type: "checkbox",
              label: "🛠️ Utilidades (Multimedia, Plantillas, CMS)",
              defaultValue: true,
              admin: { width: "50%" },
            },
          ],
        },
        {
          type: "row",
          fields: [
            {
              name: "showAdmin",
              type: "checkbox",
              label: "⚙️ Configuración y Administradores",
              defaultValue: true,
              admin: { width: "100%" },
            },
          ],
        },
      ],
    },
    {
      type: "group",
      name: "products",
      label: "Productos",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: true,
          label: "Crear productos",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer productos",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: true,
          label: "Actualizar productos",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: true,
          label: "Eliminar productos",
        },
      ],
    },
    {
      type: "group",
      name: "pages",
      label: "roles paginas",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: true,
          label: "Crear paginas",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer paginas",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: true,
          label: "Actualizar paginas",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: true,
          label: "Eliminar paginas",
        },
      ],
    },
    {
      type: "group",
      name: "categories",
      label: "Rol para las categorias",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: true,
          label: "Crear categoria",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer categoria",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: true,
          label: "Actualizar categoria",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: true,
          label: "Eliminar categoria",
        },
      ],
    },
    {
      type: "group",
      name: "orders",
      label: "Roles para ordenes",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: true,
          label: "Crear ordenes",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer ordenes",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: true,
          label: "Actualizar ordenes",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: true,
          label: "Eliminar ordenes",
        },
      ],
    },
    {
      type: "group",
      name: "tags",
      label: "Roles para las etiquetas",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: true,
          label: "Crear etiquetas",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer etiquetas",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: true,
          label: "Actualizar etiquetas",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: true,
          label: "Eliminar etiquetas",
        },
      ],
    },
    {
      type: "group",
      name: "users",
      label: "Roles para los usuarios",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: true,
          label: "Crear usuarios",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer usuarios",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: true,
          label: "Actualizar usuarios",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: true,
          label: "Eliminar usuarios",
        },
      ],
    },
    {
      type: "group",
      name: "addresses",
      label: "Roles para las direcciones",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: true,
          label: "Crear direcciones",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer direcciones",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: true,
          label: "Actualizar direcciones",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: true,
          label: "Eliminar direcciones",
        },
      ],
    },
    {
      type: "group",
      name: "payments",
      label: "Roles para los pagos",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: true,
          label: "Crear medios de pago",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer medios de pago",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: true,
          label: "Actualizar medios de pago",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: true,
          label: "Eliminar medios de pago",
        },
      ],
    },
    {
      type: "group",
      name: "statusOrders",
      label: "Roles para los estado de ordenes",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: true,
          label: "Crear estados de ordenes",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer estados de ordenes",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: true,
          label: "Actualizar estados de ordenes",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: true,
          label: "Eliminar estados de ordenes",
        },
      ],
    },
    {
      type: "group",
      name: "exchange",
      label: "Roles para la tasa de cambio",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: true,
          label: "Crear tasa de cambio",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer tasa de cambio",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: true,
          label: "Actualizar tasa de cambio",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: true,
          label: "Eliminar tasa de cambio",
        },
      ],
    },
    {
      type: "group",
      name: "invoices",
      label: "Roles para la facturación",
      fields: [
        {
          type: "checkbox",
          name: "create",
          defaultValue: true,
          label: "Crear facturas",
        },
        {
          type: "checkbox",
          name: "read",
          defaultValue: true,
          label: "Leer facturas",
        },
        {
          type: "checkbox",
          name: "update",
          defaultValue: true,
          label: "Actualizar facturas",
        },
        {
          type: "checkbox",
          name: "delete",
          defaultValue: true,
          label: "Eliminar facturas",
        },
      ],
    },
  ],
};

export default Admins;
