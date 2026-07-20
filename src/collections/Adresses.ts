import { CollectionConfig, FieldHook } from "payload/types";
import { crudAccess, publicAccess, hiddenUnless } from "../access";

/* istanbul ignore next -- dead: formatSlug no se engancha a ningún campo de esta colección */
const formatSlug: FieldHook = async ({ value, data }) => {
  // return formatted version of title if exists, else return unmodified value
  return data?.name?.replace(/ /g, "-").toLowerCase() ?? value;
};

const Addresses: CollectionConfig = {
  slug: "addresses",
  labels: { singular: "dirección", plural: "direcciones" },
  // read/create públicos: guest checkout crea/lee direcciones sin sesión
  access: crudAccess("customers", { read: publicAccess, create: publicAccess }),
  admin: {
    group: 'Clientes',
    useAsTitle: "name",
    hidden: hiddenUnless("showSales"),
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
