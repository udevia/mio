import { GlobalConfig } from "payload/types";
import POSComponent from "../components/POS/POS";
import { hiddenByResource, userCan } from "../access";

const POS: GlobalConfig = {
  slug: "pos",
  label: "Punto de Venta",
  admin: {
    group: "Ventas",
    hidden: hiddenByResource("sales"),
    components: {
      views: {
        Edit: POSComponent,
      },
    },
  },
  access: {
    read: async ({ req: { user } }) => {
      if (user?.collection === "vendedores") return true;
      if (user?.collection === "admins") return userCan(user, "sales", "read");
      return false;
    },
    update: async ({ req: { user } }) => {
      if (user?.collection === "vendedores") return true;
      if (user?.collection === "admins") return userCan(user, "sales", "update");
      return false;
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
