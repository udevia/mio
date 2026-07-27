import type { Resource } from "./index";

// Recurso → etiqueta del grupo de menú (admin.group). 1:1 con el dominio.
export const RESOURCE_GROUP: Record<Resource, string> = {
  sales: "Ventas",
  catalog: "Catálogo",
  inventory: "Inventario",
  purchasing: "Compras",
  finance: "Cuentas por pagar",
  customers: "Clientes",
  salesforce: "Fuerza de ventas",
  crm: "CRM",
  config: "Configuración",
  system: "Sistema",
};

// ============================================================================
// Registro único pantalla → recurso. FUENTE DE VERDAD del mapeo.
// De aquí sale: crudAccess (colecciones), admin.hidden (Fase B), AfterNav (Fase B)
// y requirePermission (rutas custom). Agregar/mover una pantalla = una línea.
// Ver PLAN-MATRIZ-ACCESO.md.
// ============================================================================

// Colección (slug) → recurso.
export const COLLECTION_RESOURCE: Record<string, Resource> = {
  // Ventas
  ordenes: "sales",
  "status-orders": "sales",
  cupones: "sales",
  invoices: "sales",
  cxc: "sales",
  "cxc-payments": "sales",
  // Catálogo
  productos: "catalog",
  categorias: "catalog",
  brands: "catalog",
  etiquetas: "catalog",
  banners: "catalog",
  paginas: "catalog",
  media: "catalog",
  // Inventario
  "inventory-lots": "inventory",
  "inventory-movements": "inventory",
  "inventory-adjustments": "inventory",
  "internal-transfers": "inventory",
  "transformation-orders": "inventory",
  // Compras
  "purchase-orders": "purchasing",
  compras: "purchasing",
  receptions: "purchasing",
  proveedores: "purchasing",
  // Cuentas por pagar
  cxp: "finance",
  "pagos-compras": "finance",
  "retenciones-compras": "finance",
  "notas-credito-proveedores": "finance",
  "anticipos-proveedores": "finance",
  "financial-docs": "finance",
  taxes: "finance",
  // Clientes
  users: "customers",
  addresses: "customers",
  // Fuerza de ventas
  vendedores: "salesforce",
  supervisores: "salesforce",
  "seller-backups": "salesforce",
  // CRM
  "agent-conversations": "crm",
  // Configuración
  settings: "config",
  exchange: "config",
  paymentsGateway: "config",
  "print-templates": "config",
  "report-templates": "config",
  // Sistema
  admins: "system",
  roles: "system",
  "audit-logs": "system",
  "request-logs": "system",
};

// Vista custom del admin (path) → recurso. Usado por AfterNav (Fase B) y
// como referencia del requirePermission de su router Express.
export const VIEW_RESOURCE: Record<string, Resource> = {
  "/kardex-report": "inventory",
  "/warehouse-picking": "inventory",
  "/lot-regularizer": "inventory",
  "/expiry-report": "inventory",
  "/reconciliation": "inventory",
  "/purchase-tool": "purchasing",
  "/reception-tool": "purchasing",
  "/purchase-suggestion": "purchasing",
  "/supplier-payments": "finance",
  "/cxp-aging": "finance",
  "/reporting": "config",
  "/create-user": "system",
  "/server-logs": "system",
};
