import type { Access } from "payload/config";
import payload from "payload";

// ========== Recursos y operaciones ==========
// Los permisos se agrupan por dominio de negocio, no por colección individual.
// Recurso = dominio del menú (1:1). Ver PLAN-MATRIZ-ACCESO.md.
export const RESOURCES = [
  "sales", // Ordenes, statusOrders, Cupones, Invoices, CxC, CxCPayments (+ POS)
  "catalog", // Products, Categories, Brands, Tags, Banners, Pages, Media
  "inventory", // InventoryLots, Movements, Adjustments, InternalTransfers, TransformationOrders (+ kardex/picking/lote/expiry)
  "purchasing", // Suppliers, PurchaseOrders, Purchases, Receptions (+ purchase/reception tools, sugerido)
  "finance", // CxP, Payments, Retentions, Advances, CreditNotes, FinancialDocuments, Taxes (+ supplier-payments, cxp-aging)
  "customers", // Users, Addresses
  "salesforce", // Vendedores, Supervisores, SellerBackups
  "crm", // AgentConversations
  "config", // Settings, exchange, PaymentGateway, PrintTemplates, ReportTemplates (+ reporting)
  "system", // Admins, Roles, AuditLogs, RequestLogs (+ create-user, server-logs)
] as const;

export type Resource = (typeof RESOURCES)[number];
export type CrudOp = "create" | "read" | "update" | "delete";

// ========== Kill switch de RBAC ==========
// El release 1.3.0 sale a prod SIN la matriz de roles: los admins de prod no tienen
// rol asignado y activarla los dejaría fuera del panel. Con RBAC apagado, todo admin
// autenticado puede entrar y operar (comportamiento previo a esta línea de trabajo);
// los checks de dueño/no-admin (ownReadOrStaff, loggedInOrCan) SIGUEN activos porque
// son fixes de fuga de datos del storefront, no permisos de backoffice.
// Para activar RBAC: poner true (o RBAC_ENABLED=true en el .env) y asegurar que TODO
// admin tenga `role` asignado antes de desplegar. Ver PLAN-MATRIZ-ACCESO.md.
export const RBAC_ENABLED = process.env.RBAC_ENABLED === "true";

// ========== Cache de roles ==========
// req.user.role puede llegar como id (string) o doc populado según depth.
// Cache en memoria con TTL corto; se invalida activamente desde los hooks de Roles.
const roleCache = new Map<string, { doc: any; exp: number }>();
const ROLE_CACHE_TTL_MS = 60_000;

export function invalidateRoleCache(roleId?: string) {
  if (roleId) roleCache.delete(roleId);
  else roleCache.clear();
}

export async function resolveRole(user: any): Promise<any | null> {
  if (!user || user.collection !== "admins" || !user.role) return null;
  // Populado por depth de auth (relación resuelta = objeto)
  if (typeof user.role === "object") return user.role;
  const roleId = String(user.role);
  const cached = roleCache.get(roleId);
  if (cached && cached.exp > Date.now()) return cached.doc;
  try {
    const doc = await payload.findByID({ collection: "roles", id: roleId });
    roleCache.set(roleId, { doc, exp: Date.now() + ROLE_CACHE_TTL_MS });
    return doc;
  } catch (e) {
    console.error(`[access] no se pudo resolver rol ${roleId}:`, e);
    return null;
  }
}

// ========== Checks base ==========
export async function userIsSuperAdmin(user: any): Promise<boolean> {
  // RBAC apagado: no hay jerarquía de roles → todo admin cuenta como super.
  if (!RBAC_ENABLED) return Boolean(user && user.collection === "admins");
  const role = await resolveRole(user);
  return Boolean(role?.isSuperAdmin);
}

export async function userCan(
  user: any,
  resource: Resource,
  op: CrudOp
): Promise<boolean> {
  if (!user || user.collection !== "admins") return false;
  // Bloqueo estricto: mientras deba cambiar su contraseña temporal, no puede ESCRIBIR
  // nada (sí leer, para navegar y cambiarla). El cambio de su propia contraseña pasa
  // por el access `self` de Admins, que no usa userCan, así que no queda atrapado.
  if (op !== "read" && user.mustChangePassword === true) return false;
  // RBAC apagado: cualquier admin autenticado opera todo (el bloqueo de contraseña
  // temporal de arriba sí se mantiene, es parte del alta de usuarios).
  if (!RBAC_ENABLED) return true;
  const role = await resolveRole(user);
  if (!role) return false;
  if (role.isSuperAdmin) return true;
  return Boolean(role.permissions?.[resource]?.[op]);
}

// ========== Access functions de Payload ==========
// can('inventory','update') → access function para colecciones.
export const can =
  (resource: Resource, op: CrudOp): Access =>
  async ({ req }) =>
    userCan(req?.user, resource, op);

export const isSuperAdmin: Access = async ({ req }) =>
  userIsSuperAdmin(req?.user);

// Gate de entrada al panel admin (access.admin de la colección Admins).
// Super-admin siempre; el resto según el flag canAccessAdminPanel del rol.
export const canEnterAdminPanel: Access = async ({ req }) => {
  // RBAC apagado: entra cualquier admin autenticado. Sin esto, los admins de prod
  // (que no tienen `role`) quedarían bloqueados fuera del panel tras el deploy.
  if (!RBAC_ENABLED) return Boolean(req?.user && req.user.collection === "admins");
  const role = await resolveRole(req?.user);
  if (!role) return false;
  return role.isSuperAdmin === true || role.canAccessAdminPanel === true;
};

// OR lógico de access functions — para excepciones de negocio
// (ej: anyOf(can('customers','update'), isVendedor))
export const anyOf =
  (...fns: Access[]): Access =>
  async (args) => {
    for (const fn of fns) {
      if (await fn(args)) return true;
    }
    return false;
  };

export const isVendedor: Access = ({ req }) =>
  req?.user?.collection === "vendedores";

export const isSupervisor: Access = ({ req }) =>
  req?.user?.collection === "supervisores";

export const isOwnUser: Access = ({ req, id }) =>
  Boolean(req?.user && id && String(req.user.id) === String(id));

export const anyLoggedIn: Access = ({ req }) => Boolean(req?.user);

export const publicAccess: Access = () => true;

// Read público para el storefront (guests/clientes/vendedores) PERO gateado por rol
// para los admins. Resuelve la doble necesidad: la tienda lee sin login y el menú del
// panel respeta el rol (Payload deriva la visibilidad del menú de `access.read`).
export const publicReadOrCan =
  (resource: Resource): Access =>
  async (args) => {
    const user = (args as any)?.req?.user;
    if (!user || user.collection !== "admins") return true; // storefront: público
    return userCan(user, resource, "read"); // admins: por matriz de rol
  };

// Igual que publicReadOrCan pero exige estar logueado para los no-admins (no guests).
// Para colecciones internas que no son de la tienda pública (Kardex, plantillas).
export const loggedInOrCan =
  (resource: Resource): Access =>
  async (args) => {
    const user = (args as any)?.req?.user;
    if (!user) return false; // guests no
    // Roles operativos del backoffice (no usan la matriz de permisos): lectura OK.
    if (user.collection === "vendedores" || user.collection === "supervisores") return true;
    // Clientes del storefront (colección `users`) NO deben leer recursos de backoffice
    // (Kardex, plantillas). Antes cualquier no-admin pasaba y filtraba estos datos.
    if (user.collection !== "admins") return false;
    return userCan(user, resource, "read"); // admins: por matriz de rol
  };

// Lectura de colecciones con datos del CLIENTE (direcciones, facturas): cada usuario
// del storefront ve SOLO lo suyo (Payload aplica el Where devuelto como filtro), el
// staff operativo (vendedores/supervisores) ve todo para asistir, admins por matriz,
// y los invitados nada. Reemplaza a publicReadOrCan, que permitía a cualquiera
// (incluso sin login) leer TODAS las direcciones/facturas.
export const ownReadOrStaff =
  (resource: Resource, ownerField: string): Access =>
  async (args) => {
    const user = (args as any)?.req?.user;
    if (!user) return false; // guests: nada
    if (user.collection === "admins") return userCan(user, resource, "read");
    if (user.collection === "vendedores" || user.collection === "supervisores") return true;
    if (user.collection === "users") return { [ownerField]: { equals: user.id } };
    return false;
  };

// CRUD completo de una vez, con overrides para excepciones:
// access: crudAccess('catalog', { read: publicAccess })
export function crudAccess(
  resource: Resource,
  overrides: Partial<Record<CrudOp, Access>> = {}
): Record<CrudOp, Access> {
  return {
    create: overrides.create ?? can(resource, "create"),
    read: overrides.read ?? can(resource, "read"),
    update: overrides.update ?? can(resource, "update"),
    delete: overrides.delete ?? can(resource, "delete"),
  };
}

// ========== Visibilidad de menú (admin.hidden) ==========
// Deriva del MISMO permiso que la seguridad: una colección se ve en el menú sii el rol
// puede leer su recurso. Fuente única (permissions), no un eje aparte. user llega del /me
// del panel con role populado (depth 1). Fallback: oculto (sin rol no ve nada del panel).
export function hiddenByResource(resource: Resource) {
  return ({ user }: { user: any }): boolean => {
    if (!user) return false;
    if (user.collection && user.collection !== "admins") return true; // no-admins: fuera del panel
    if (!RBAC_ENABLED) return false; // RBAC apagado: el menú no se gatea por rol
    const role = user?.role;
    if (!role) return false;
    if (role.isSuperAdmin) return false; // super ve todo
    return role.permissions?.[resource]?.read !== true; // oculta si no puede leer el recurso
  };
}
