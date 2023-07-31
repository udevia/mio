import { buildConfig } from "payload/config";
import path from "path";
import Products from "./collections/Products";
import Users from "./collections/Users";
import Media from "./collections/Media";
import Categories from "./collections/Categories";
import Orders from "./collections/Orders";
import Tags from "./collections/Tags";
import Pages from "./collections/Pages";
import Addresses from "./collections/Adresses";
import paymentsGateway from "./collections/PaymentGateway";
import statusOrders from "./collections/statusOrders";
import Exchange from "./collections/exchange";
import Invoices from "./collections/invoices";
import { Logo } from "./graphics/Logo";
import { Icon } from "./graphics/Icon";
import Admins from "./collections/Admins";

export default buildConfig({
  serverURL: process.env.PAYLOAD_URL,
  admin: {
    user: Admins.slug,
    meta: {
      titleSuffix: "- Administrativo web",
      favicon: "/assets/logo.png",
      ogImage: "/assets/logo.png",
    },
    components: {
      graphics: {
        Logo,
        Icon,
      },
    },
  },
  cors: [
    "http://localhost:8000",
    "https://balystiendas.com",
    "https://balystiendas.com/",
    "https://www.app-xyz.balystiendas.com",
    "https://www.app-xyz.balystiendas.com/",
  ],
  csrf: [
    "http://localhost:8000",
    "https://balystiendas.com",
    "https://balystiendas.com/",
    "http://localhost:3000",
    "https://www.app-xyz.balystiendas.com",
    "https://www.app-xyz.balystiendas.com/",
  ],
  rateLimit: {
    trustProxy: true,
  },
  collections: [
    Users,
    // Add Collections here
    Pages,
    Products,
    Media,
    Categories,
    Orders,
    Tags,
    Addresses,
    paymentsGateway,
    statusOrders,
    Exchange,
    Invoices,
    Admins,
  ],
  typescript: {
    outputFile: path.resolve(__dirname, "payload-types.ts"),
  },
  graphQL: {
    schemaOutputFile: path.resolve(__dirname, "generated-schema.graphql"),
  },
});
