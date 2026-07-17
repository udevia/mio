import { CollectionConfig, FieldHook } from "payload/types";

/* istanbul ignore next -- dead: formatSlug no se engancha a ningún campo de esta colección */
const formatSlug: FieldHook = async ({ value, data }) => {
  // return formatted version of title if exists, else return unmodified value
  return data?.name?.replace(/ /g, "-").toLowerCase() ?? value;
};

const Exchange: CollectionConfig = {
  slug: "exchange",
  labels: { singular: "tasa de cambio", plural: "tasas de cambio" },
  access: {
    read: ({ req: { user } }): boolean => true,
    update: ({ req: { user } }): boolean => user?.exchange?.update,
    create: ({ req: { user } }): boolean => user?.exchange?.create,
    delete: ({ req: { user } }): boolean => user?.exchange?.delete,
  },
  admin: {
    useAsTitle: "name",
    hidden: ({ user }: { user: any }) => !user?.menuConfig?.showFinance,
  },
  fields: [
    {
      name: "name",
      label: "Fecha de tasa",
      type: "text",
      required: true,
    },
    {
      name: "price",
      label: "Tasa Oficial",
      type: "text",
      required: true,
    },
    {
      name: "specialPrice",
      label: "Tasa Especial (Recepción USD)",
      type: "text",
      required: false,
      admin: {
        description: "Esta tasa se usará solo cuando se active el modo especial (Ctrl+Shift+D) para recibir pagos en dólares a un valor distinto.",
      }
    },
    {
      name: "is_active",
      label: "Activa actualmente?",
      type: "checkbox",
      defaultValue: true,
    },
  ],
};

export default Exchange;
