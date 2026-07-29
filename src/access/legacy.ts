import type { Access } from "payload/config";
import type { CollectionConfig } from "payload/types";
import { RBAC_ENABLED } from "./index";

// ========== Esquema de permisos PREVIO a RBAC ==========
// Este release sale con RBAC apagado (ver index.ts). Sin esto, el kill switch daría
// CRUD total a todo admin, lo que ABRE permisos respecto a prod: hay admins con flags
// en false (editor@, datos@) y 17 admins sin los grupos de permisos, que hoy no pueden
// escribir en estas colecciones porque el access viejo leía `user?.<grupo>?.<op>` y
// `undefined` deniega.
//
// Se replica ese comportamiento tal cual, per-colección (no por dominio: los flags
// viejos eran por colección y agruparlos cambiaría los permisos). Se aplica como
// transform sobre la lista de colecciones para no tocar los 44 archivos que ya usan
// crudAccess(). Al activar RBAC este transform se vuelve un no-op.
//
// DESVIACIONES deliberadas respecto a v1.1.1, ambas son fixes de fuga de datos que NO
// se revierten:
//  - `addresses.read` y `invoices.read` eran `user?.x?.read || true` → lectura pública
//    de 3.136 direcciones y 3.184 facturas, incluso sin sesión. Se conserva el
//    ownReadOrStaff de v1.3.0 (cada cliente ve lo suyo, staff ve todo).
//  - v1.1.1 usaba `user.pages.update` / `user?.users.read` sin optional chaining, que
//    lanza TypeError para un admin sin ese grupo. Acá se usa `?.`: mismo resultado
//    efectivo (deniega) pero sin reventar la request.

// Lee el flag viejo del doc del usuario: undefined/false → deniega.
const flag = (group: string, op: string): Access =>
  ({ req }) => Boolean((req?.user as any)?.[group]?.[op]);

// Semántica "permitir salvo que esté explícitamente en false", que traía Orders.
const flagUnlessFalse = (group: string, op: string): Access =>
  ({ req }) => (req?.user as any)?.[group]?.[op] !== false;

// Las reglas de abajo describen SOLO a los admins: los flags viejos vivían en el doc del
// admin y nunca gatearon al storefront ni a vendedores/supervisores. Para todo lo que no
// sea un admin se delega al access que declara la colección en este release — que es lo
// que necesita el front (crear su pedido, editar su propia orden, vendedor que asiste).
// Sin esta delegación el checkout del storefront se rompía.
const onlyAdmins = (legacy: Access, original?: Access): Access =>
  async (args) => {
    const user = (args as any)?.req?.user;
    if (user?.collection !== "admins") return original ? original(args) : false;
    return legacy(args);
  };

// NO se replica el ocultado de menú por `menuConfig`. Payload le pasa a `admin.hidden`
// el payload del JWT (email/id/collection/iat/exp), NO el documento del usuario, así que
// `user.menuConfig` es siempre undefined ahí: el `hidden: !user?.menuConfig?.showX` de
// v1.1.1 nunca ocultó nada en prod, y replicarlo solo lograría ocultarle esas colecciones
// a TODOS. Por lo mismo el `hiddenByResource` de v1.3.0 tampoco gateaba (de ahí CustomNav,
// que se trae /me por su cuenta). Lo que sí filtra el menú de verdad es `access.read`:
// Payload consulta /api/access y no lista lo que el usuario no puede leer — eso queda
// cubierto por las reglas de abajo. AfterNav sí gatea por menuConfig porque usa useAuth().
type LegacyRule = {
  access: Partial<Record<"create" | "read" | "update" | "delete", Access>>;
};

// Un entry por colección que tenía flags por-admin en v1.1.1. `read` solo se sobreescribe
// donde el esquema viejo era MÁS restrictivo que el actual; donde era público (productos,
// categorías, etiquetas, páginas, medios de pago, estados) se deja el del release, que ya
// resuelve en lo mismo con RBAC apagado.
export const LEGACY_RULES: Record<string, LegacyRule> = {
  productos: {
    access: { create: flag("products", "create"), update: flag("products", "update"), delete: flag("products", "delete") },
  },
  paginas: {
    access: { create: flag("pages", "create"), update: flag("pages", "update"), delete: flag("pages", "delete") },
  },
  categorias: {
    access: { create: flag("categories", "create"), update: flag("categories", "update"), delete: flag("categories", "delete") },
  },
  etiquetas: {
    access: { create: flag("tags", "create"), update: flag("tags", "update"), delete: flag("tags", "delete") },
  },
  ordenes: {
    // Orders permitía salvo false explícito, y el delete quedaba en `|| true` para admins.
    access: {
      create: flagUnlessFalse("orders", "create"),
      update: flagUnlessFalse("orders", "update"),
      delete: () => true,
    },
  },
  users: {
    access: { read: flag("users", "read"), update: flag("users", "update"), delete: flag("users", "delete") },
  },
  addresses: {
    // read NO se toca: se conserva ownReadOrStaff (ver desviaciones arriba).
    access: { update: flag("addresses", "update"), delete: flag("addresses", "delete") },
  },
  invoices: {
    // read NO se toca: se conserva ownReadOrStaff (ver desviaciones arriba).
    access: { update: flag("invoices", "update"), delete: flag("invoices", "delete") },
  },
  paymentsGateway: {
    access: { create: flag("payments", "create"), update: flag("payments", "update"), delete: flag("payments", "delete") },
  },
  "status-orders": {
    access: { create: flag("statusOrders", "create"), update: flag("statusOrders", "update"), delete: flag("statusOrders", "delete") },
  },
  exchange: {
    access: { create: flag("exchange", "create"), update: flag("exchange", "update"), delete: flag("exchange", "delete") },
  },
  admins: {
    // v1.1.1 gateaba la colección admins con el MISMO grupo `users`.
    access: { read: flag("users", "read"), create: flag("users", "create"), delete: flag("users", "delete") },
  },
};

// Aplicar DESPUÉS de withMenuVisibility (solo sobreescribe `access`, no toca el menú).
export function withLegacyAccess(cols: CollectionConfig[]): CollectionConfig[] {
  if (RBAC_ENABLED) return cols; // RBAC activo: manda la matriz de roles
  return cols.map((c) => {
    const rule = LEGACY_RULES[c.slug];
    if (!rule) return c;
    const access: any = { ...(c.access || {}) };
    for (const [op, legacyFn] of Object.entries(rule.access)) {
      access[op] = onlyAdmins(legacyFn as Access, (c.access as any)?.[op]);
    }
    return { ...c, access };
  });
}
