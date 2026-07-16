import { CollectionConfig } from "payload/types";

// Versión simplificada de Settings para probar
const Settings: CollectionConfig = {
  slug: "settings",
  labels: { 
    singular: "Configuración", 
    plural: "Configuraciones" 
  },
  admin: {
    useAsTitle: "name",
    description: "Configuración general de la tienda",
  },
  access: {
    read: ({ req: { user } }): boolean => {
      if (!user) return false;
      return user?.collection === 'admins';
    },
    update: ({ req: { user } }): boolean => {
      if (!user) return false;
      return user?.collection === 'admins';
    },
    create: ({ req: { user } }): boolean => {
      if (!user) return false;
      return user?.collection === 'admins';
    },
    delete: ({ req: { user } }): boolean => {
      if (!user) return false;
      return user?.collection === 'admins';
    },
  },
  fields: [
    {
      name: "name",
      label: "Nombre de la configuración",
      type: "text",
      required: true,
      defaultValue: "Configuración Principal",
    },
    {
      name: "storeName",
      label: "Nombre de la tienda",
      type: "text",
      required: true,
      defaultValue: "Inversiones Loan",
    },
    {
      name: "defaultTax",
      label: "Impuesto por defecto (%)",
      type: "number",
      defaultValue: 16,
    },
    {
      name: "isActive",
      label: "Configuración activa",
      type: "checkbox",
      defaultValue: true,
    },
  ],
};

export default Settings;

