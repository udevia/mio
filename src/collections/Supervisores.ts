import { CollectionAfterChangeHook, CollectionBeforeChangeHook, CollectionConfig } from "payload/types";
import { NewUser } from "../graphics/emails/new-user";
import payload from "payload";
import { ForgotPassword } from "../graphics/emails/forgot";
import { crudAccess, anyOf, isSupervisor, can, hiddenUnless } from "../access";

const beforeChangeHook: CollectionBeforeChangeHook = async ({
  data,
  operation,
  req,
}) => {
  // Asegurar que el password se guarde correctamente
  if (operation === 'update' && data.password) {
    console.log(`[Supervisores] Actualizando contraseña para supervisor: ${data.email || 'N/A'}`);
  }
  if (operation === 'create' && !data.password) {
    console.log(`[Supervisores] ADVERTENCIA: Creando supervisor sin contraseña: ${data.email || 'N/A'}`);
  }
  return data;
};

const afterChangeHook: CollectionAfterChangeHook = async ({
  doc,
  req,
  previousDoc,
  operation,
}) => {
  if (operation == "create") {
    payload.sendEmail({
      to: doc.email,
      subject: "Bienvenido a Inversiones Loan - Supervisor",
      from: "non-reply@inverloan.com",
      html: NewUser(doc.name),
    });
  }
};

const Supervisores: CollectionConfig = {
  slug: "supervisores",
  auth: {
    forgotPassword: {
      generateEmailHTML: ({ req, token, user }) =>
        ForgotPassword({ req, token, user }),
      generateEmailSubject: ({ req, token, user }) =>
        `Hola! ${user.name}, cambia aqui tu contraseña`,
    },
  },
  admin: {
    group: 'Fuerza de ventas',
    useAsTitle: "name",
    hidden: hiddenUnless("showAdmin"),
  },
  // supervisores acceden a su propia colección; admins con permiso admin gestionan
  access: crudAccess("admin", {
    read: anyOf(isSupervisor, can("admin", "read")),
    update: anyOf(isSupervisor, can("admin", "update")),
  }),
  hooks: {
    beforeChange: [beforeChangeHook],
    afterChange: [afterChangeHook],
  },
  fields: [
    {
      name: "name",
      label: "Nombre completo",
      type: "text",
      required: true,
    },
    {
      name: "email",
      label: "Email",
      type: "email",
      required: true,
      unique: true,
    },
    {
      name: "dni",
      label: "DNI",
      type: "text",
      required: false,
    },
    {
      name: "phone",
      label: "Teléfono",
      type: "text",
      required: false,
    },
    {
      name: "isActive",
      label: "Activo",
      type: "checkbox",
      defaultValue: true,
    },
  ],
};

export default Supervisores;

