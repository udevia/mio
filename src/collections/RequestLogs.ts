import { CollectionConfig } from "payload/types";
import { can, isSuperAdmin } from "../access";

// Log de peticiones HTTP. Escrito por lotes vía Mongo directo (src/middleware/requestLogger.ts).
// TTL de 90 días (índice creado en onInit de server.ts).
const RequestLogs: CollectionConfig = {
  slug: "request-logs",
  labels: { singular: "Petición", plural: "Auditoría (peticiones)" },
  admin: {
    useAsTitle: "path",
    group: "Administración",
    defaultColumns: ["timestamp", "method", "path", "statusCode", "durationMs", "actorLabel"],
    description: "Peticiones HTTP al backend (retención 90 días).",
  },
  access: {
    read: can("system", "read"),
    create: () => false,
    update: () => false,
    delete: isSuperAdmin,
  },
  fields: [
    { name: "timestamp", type: "date", required: true, index: true, admin: { date: { pickerAppearance: "dayAndTime" } } },
    { name: "method", type: "text" },
    { name: "path", type: "text", index: true },
    { name: "statusCode", type: "number", index: true },
    { name: "durationMs", type: "number" },
    { name: "actorLabel", type: "text" },
    { name: "actorId", type: "text", index: true },
    { name: "actorCollection", type: "text" },
    { name: "source", type: "text", index: true },
    { name: "ip", type: "text" },
    { name: "userAgent", type: "text" },
    { name: "contentLength", type: "number" },
  ],
};

export default RequestLogs;
