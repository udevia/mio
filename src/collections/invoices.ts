import { CollectionConfig } from "payload/types";

const Invoices: CollectionConfig = {
  slug: "invoices",
  labels: { singular: "Dato de facturacion", plural: "Datos de facturacion" },
  access: {
    read: ({ req: { user } }): boolean => {
      return user?.invoices?.read || true; // Permitir lectura pública
    },
    update: ({ req: { user } }): boolean => user?.invoices?.update,
    create: ({ req }): boolean => {
      // Permitir crear si no hay usuario (guest checkout) o si el usuario tiene permisos
      if (!req || !req.user) {
        return true; // Permitir creación para guests
      }
      return req.user?.invoices?.create || true;
    },
    delete: ({ req: { user } }): boolean => user?.invoices?.delete,
  },
  admin: {
    useAsTitle: "name",
    hidden: ({ user }: { user: any }) => !user?.menuConfig?.showSales,
  },
  fields: [
    {
      name: "name",
      label: "Nombre de la razon social",
      type: "text",
      required: true,
    },
    {
      name: "dni",
      label: "Documento",
      type: "text",
      required: true,
    },
    {
      name: "is_active",
      label: "Activo",
      type: "checkbox",
      defaultValue: true,
    },
    {
      name: "dniType",
      label: "Tipo de documento",
      type: "select",
      options: [
        {
          label: "Cedula",
          value: "V",
        },
        {
          label: "RIF",
          value: "J",
        },
        {
          label: "Extranjero",
          value: "E",
        },
        {
          label: "Gobierno",
          value: "G",
        },
      ],
    },
    {
      name: "user",
      label: "Usuario",
      type: "relationship",
      relationTo: "users",
      hasMany: false,
      required: false, // Opcional para permitir invoices de guests
      admin: { position: "sidebar" },
    },
    {
      name: "email",
      label: "Email",
      type: "email",
      required: false,
      admin: { position: "sidebar" },
    },
    {
      name: "phone",
      label: "Teléfono",
      type: "text",
      required: false,
      admin: { position: "sidebar" },
    },
  ],
};

export default Invoices;
