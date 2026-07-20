import { CollectionConfig, FieldHook } from "payload/types";
import { crudAccess, publicAccess } from "../access";

const statusOrders: CollectionConfig = {
  slug: "status-orders",
  labels: { singular: "Estado de orden", plural: "Estados de ordenes" },
  access: crudAccess("sales", { read: publicAccess }),
  admin: {
    group: 'Ventas',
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
