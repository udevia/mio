import { CollectionConfig, FieldHook } from "payload/types";

/* istanbul ignore next -- dead: formatSlug no se engancha a ningún campo de esta colección */
const formatSlug: FieldHook = async ({ value, data }) => {
  // return formatted version of title if exists, else return unmodified value
  return data?.name?.replace(/ /g, "-").toLowerCase() ?? value;
};

const Addresses: CollectionConfig = {
  slug: "addresses",
  labels: { singular: "dirección", plural: "direcciones" },
  access: {
    read: ({ req: { user } }): boolean => user?.addresses?.read || true, // Permitir lectura pública
    update: ({ req: { user } }): boolean => user?.addresses?.update,
    create: ({ req }): boolean => {
      // Permitir crear si no hay usuario (guest checkout) o si el usuario tiene permisos
      if (!req || !req.user) {
        return true; // Permitir creación para guests
      }
      return req.user?.addresses?.create || true;
    },
    delete: ({ req: { user } }): boolean => user?.addresses?.delete,
  },
  admin: {
    useAsTitle: "name",
    hidden: ({ user }: { user: any }) => !user?.menuConfig?.showSales,
  },
  fields: [
    {
      name: "name",
      label: "Nombre",
      type: "text",
      required: true,
    },
    {
      name: "address",
      label: "Direccion",
      type: "textarea",
      required: true,
    },
    {
      name: "is_active",
      label: "Activo",
      type: "checkbox",
      defaultValue: true,
    },
    {
      name: "usedByUsers",
      label: "Usuario",
      type: "relationship",
      relationTo: "users",
      hasMany: false,
    },
  ],
};

export default Addresses;
