import { CollectionAfterChangeHook, CollectionConfig } from "payload/types";
import { NewUser } from "../graphics/emails/new-user";
import payload from "payload";
import { ForgotPassword } from "../graphics/emails/forgot";
import { crudAccess, hiddenUnless, userIsSuperAdmin, canEnterAdminPanel } from "../access";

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
    hidden: hiddenUnless("showAdmin"),
  },
  access: { ...crudAccess("admin"), admin: canEnterAdminPanel as any },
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
  ],
};

export default Admins;
