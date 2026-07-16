import { GlobalConfig } from "payload/types";
import POSComponent from "../components/POS/POS";

const POS: GlobalConfig = {
  slug: "pos",
  label: "Punto de Venta",
  admin: {
    components: {
      views: {
        Edit: POSComponent,
      },
    },
  },
  access: {
    read: ({ req: { user } }) => {
      return user?.collection === "admins" || user?.collection === "vendedores";
    },
    update: ({ req: { user } }) => {
      return user?.collection === "admins" || user?.collection === "vendedores";
    },
  },
  fields: [
    {
      name: "dummy",
      type: "text",
      admin: {
        hidden: true,
      },
    },
  ],
};

export default POS;
