import { CollectionConfig } from "payload/types";
import { can, isSuperAdmin } from "../access";

// Bitácora inmutable de cambios de datos (quién cambió qué, antes/después).
// Solo se escribe vía Local API con overrideAccess (ver src/hooks/audit.ts).
// Sin TTL: retención permanente (valor legal/contable).
const AuditLogs: CollectionConfig = {
  slug: "audit-logs",
  labels: { singular: "Registro de auditoría", plural: "Auditoría (cambios)" },
  admin: {
    useAsTitle: "summary",
    group: "Administración",
    defaultColumns: ["timestamp", "collectionSlug", "operation", "actorLabel", "source"],
    description: "Historial inmutable de cambios en los datos.",
  },
  access: {
    read: can("system", "read"),
    create: () => false,
    update: () => false,
    delete: isSuperAdmin, // solo super-admin puede purgar manualmente si hiciera falta
  },
  fields: [
    { name: "timestamp", type: "date", required: true, index: true, admin: { date: { pickerAppearance: "dayAndTime" } } },
    { name: "summary", type: "text", admin: { readOnly: true } },
    { name: "collectionSlug", type: "text", required: true, index: true },
    { name: "docId", type: "text", index: true },
    { name: "operation", type: "select", required: true, options: ["create", "update", "delete"] },
    { name: "actorLabel", type: "text", admin: { description: "Identificación del actor en texto plano (persiste aunque se borre el usuario)." } },
    { name: "actorId", type: "text", index: true },
    { name: "actorCollection", type: "text" },
    { name: "source", type: "select", options: ["admin_panel", "api", "custom_route", "a2_sync", "raw_mongo", "system"], defaultValue: "system" },
    { name: "changes", type: "json", admin: { description: "{campo: {before, after}} — solo lo que cambió." } },
    { name: "docSnapshot", type: "json", admin: { description: "Documento completo (solo en delete)." } },
  ],
};

export default AuditLogs;
