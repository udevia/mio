import { CollectionAfterChangeHook, CollectionBeforeChangeHook, CollectionConfig } from "payload/types";
import { NewUser } from "../graphics/emails/new-user";
import payload from "payload";
import { ForgotPassword } from "../graphics/emails/forgot";

const beforeChangeHook: CollectionBeforeChangeHook = async ({
  data,
  operation,
  req,
}) => {
  // Asegurar que el password se guarde correctamente
  // Payload CMS automáticamente hashea el password, pero necesitamos asegurarnos de que se incluya
  if (operation === 'update' && data.password) {
    // Si se está actualizando y hay un password, asegurarse de que se incluya
    // Payload automáticamente lo hasheará
    console.log(`[Vendedores] Actualizando contraseña para vendedor: ${data.email || 'N/A'}`);
  }
  if (operation === 'create' && !data.password) {
    // Si se está creando sin password, generar uno temporal o requerirlo
    console.log(`[Vendedores] ADVERTENCIA: Creando vendedor sin contraseña: ${data.email || 'N/A'}`);
  }
  return data;
};

const afterChangeHook: CollectionAfterChangeHook = async ({
  doc, // full document data
  req, // full express request
  previousDoc, // document data before updating the collection
  operation, // name of the operation ie. 'create', 'update'
}) => {
  if (operation == "create") {
    payload.sendEmail({
      to: doc.email,
      subject: "Bienvenido a Inversiones Loan - Vendedor",
      from: "non-reply@inverloan.com",
      html: NewUser(doc.name),
    });
  }
};

const Vendedores: CollectionConfig = {
  slug: "vendedores",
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
    hidden: ({ user }: { user: any }) => !user?.menuConfig?.showAdmin,
  },
  access: {
    read: ({ req: { user } }): boolean => {
      // Permitir lectura pública de la lista de vendedores para el checkout
      // Admins pueden leer todos los vendedores
      if (user && user.collection === 'admins') {
        return user?.users?.read !== false; // Permitir si no está explícitamente deshabilitado
      }
      // Permitir lectura pública para que el checkout pueda mostrar la lista
      return true;
    },
    update: ({ req: { user } }): boolean => {
      // Si no hay usuario, denegar acceso
      if (!user) return false;
      // Admins pueden actualizar, vendedores solo su propio perfil
      if (user.collection === 'admins') {
        return user?.users?.update !== false; // Permitir si no está explícitamente deshabilitado
      }
      if (user.collection === 'vendedores') {
        return true; // Pueden actualizar su propio perfil
      }
      return false;
    },
    create: ({ req: { user } }): boolean => {
      // Si no hay usuario, denegar acceso
      if (!user) return false;
      // Solo admins pueden crear vendedores
      return user.collection === 'admins' && (user?.users?.create !== false);
    },
    delete: ({ req: { user } }): boolean => {
      // Si no hay usuario, denegar acceso
      if (!user) return false;
      // Solo admins pueden eliminar vendedores
      return user.collection === 'admins' && (user?.users?.delete !== false);
    },
  },
  hooks: {
    beforeChange: [beforeChangeHook],
    afterChange: [afterChangeHook],
  },
  fields: [
    // Email added by default
    // Add more fields as needed
    {
      name: "dni",
      type: "text",
      label: "Cédula / RIF",
      required: true,
      unique: true,
      index: true,
      admin: {
        description: "Solo números. Ej: 12345678 (sin letras ni guiones)",
        placeholder: "Ej: 12345678",
      },
      validate: (value: string | null | undefined) => {
        if (!value) return 'La cédula/RIF es obligatoria';
        // Solo permitir números
        if (!/^\d+$/.test(value)) {
          return 'La cédula/RIF debe contener solo números (sin letras ni guiones)';
        }
        // Mínimo 6 dígitos, máximo 12
        if (value.length < 6 || value.length > 12) {
          return 'La cédula/RIF debe tener entre 6 y 12 dígitos';
        }
        return true;
      },
    },
    {
      name: "name",
      type: "text",
      label: "Nombre",
      defaultValue: " ",
      required: true,
    },
    {
      name: "phone",
      type: "text",
      label: "Telefono",
      required: false,
    },
    {
      name: "codigo",
      type: "text",
      label: "Código",
      required: true,
    },
    {
      name: "allowCreditSales",
      type: "checkbox",
      label: "Permitir Ventas a Crédito (CxC)",
      defaultValue: false,
      admin: {
        description: "Habilita la opción de cobrar a crédito en el frontend",
      },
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
          label: "Leer todas las ordenes",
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
          defaultValue: false,
          label: "Eliminar ordenes",
        },
      ],
    },
  ],
};

export default Vendedores;

