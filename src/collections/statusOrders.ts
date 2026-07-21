import { CollectionConfig, FieldHook } from "payload/types";
import { crudAccess, publicAccess, publicReadOrCan } from "../access";

const statusOrders: CollectionConfig = {
  slug: "status-orders",
  labels: { singular: "Estado de orden", plural: "Estados de ordenes" },
  access: crudAccess("sales", { read: publicReadOrCan("sales") }),
  admin: {
    useAsTitle: "name",
  },
  fields: [
    {
      name: "name",
      label: "Nombre",
      type: "text",
      required: true,
    },
  ],
};

export default statusOrders;
