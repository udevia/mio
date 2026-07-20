import { CollectionConfig } from "payload/types";
import { crudAccess, publicAccess, hiddenUnless } from "../access";

const Invoices: CollectionConfig = {
  slug: "invoices",
  labels: { singular: "Dato de facturacion", plural: "Datos de facturacion" },
  // Lectura y creación públicas: el checkout de invitados crea datos de facturación.
  access: crudAccess("sales", { read: publicAccess, create: publicAccess }),
  admin: {
    group: 'Ventas',
    useAsTitle: "name",
    hidden: hiddenUnless("showSales"),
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
