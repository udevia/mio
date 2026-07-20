import { CollectionAfterChangeHook, CollectionConfig } from "payload/types";
import { NewUser } from "../graphics/emails/new-user";
import payload from "payload";
import { ForgotPassword } from "../graphics/emails/forgot";
import { crudAccess, hiddenUnless, userIsSuperAdmin, canEnterAdminPanel, anyOf, isOwnUser, can } from "../access";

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
    group: 'Sistema',
    useAsTitle: "email",
    hidden: hiddenUnless("showAdmin"),
  },
  // update: además del permiso admin, cada quien puede editar su propio registro
  // (necesario para cambiar su contraseña, incluso con mustChangePassword activo).
  access: { ...crudAccess("admin"), update: anyOf(isOwnUser, can("admin", "update")), admin: canEnterAdminPanel as any },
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
      required: true,
      admin: {
        description:
          "Define qué puede ver y hacer este administrador en el panel.",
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
  ],
};

export default Admins;
