import { CollectionConfig, FieldHook } from "payload/types";
import { crudAccess, publicAccess, hiddenUnless } from "../access";

const formatSlug: FieldHook = async ({ value, data }) => {
  // return formatted version of title if exists, else return unmodified value
  return data?.title?.replace(/ /g, "-").toLowerCase() ?? value;
};

const Tags: CollectionConfig = {
  slug: "etiquetas",
  access: crudAccess("catalog", { read: publicAccess }),
  admin: {
    group: 'Catálogo',
    useAsTitle: "title",
    hidden: hiddenUnless("showInventory"),
  },
  fields: [
    {
      name: "title",
      label: "Nombre de la etiqueta",
      type: "text",
      required: true,
    },
    {
      name: "slug",
      type: "text",
      hooks: {
        beforeChange: [formatSlug],
      },
      unique: true,
      admin: {
        readOnly: true,
      },
    },
  ],
};

export default Tags;
