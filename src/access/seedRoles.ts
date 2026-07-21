import payload from "payload";
import { RESOURCES } from "./index";

const allPermissions = (value: boolean) =>
  Object.fromEntries(RESOURCES.map((r) => [r, { create: value, read: value, update: value, delete: value }]));

const readOnlyPermissions = () =>
  Object.fromEntries(RESOURCES.map((r) => [r, { create: false, read: true, update: false, delete: false }]));

// Matriz por dominio: `full` = CRUD completo, `read` = solo lectura, resto sin acceso.
// perms({ finance: 'full', sales: 'read' }) → finance rwud, sales r, demás nada.
const perms = (map: Record<string, "full" | "read">) =>
  Object.fromEntries(
    RESOURCES.map((r) => {
      const m = map[r];
      return [r, { create: m === "full", read: m === "full" || m === "read", update: m === "full", delete: m === "full" }];
    })
  );

const menu = (flags: Partial<Record<string, boolean>>) => ({
  showInventory: false, showSales: false, showPurchasing: false, showFinance: false,
  showAI: false, showUtils: false, showAdmin: false, ...flags,
});

// Crea el rol si no existe (por nombre); devuelve su id. Idempotente.
async function ensureRole(name: string, data: Record<string, any>): Promise<string> {
  const found = await payload.find({ collection: "roles", where: { name: { equals: name } }, limit: 1, overrideAccess: true });
  if (found.totalDocs > 0) return String(found.docs[0].id);
  const created = await payload.create({ collection: "roles", overrideAccess: true, data: { name, ...data } as any });
  return String(created.id);
}

// Migración: crea los roles base y asigna a los admins existentes.
// Jerarquía: 1 super-admin (gestiona roles) por encima de N administradores.
// - Los admins sin rol reciben "administrador" (acceso completo salvo gestión de roles).
// - Si NO existe ningún super-admin todavía, se promueve a UNO: el de
//   SUPER_ADMIN_EMAIL si está definido, si no el admin más antiguo.
export async function seedRoles(): Promise<void> {
  try {
    const superAdminId = await ensureRole("super-admin", {
      description: "Acceso total + gestión de roles. Debe existir sólo en pocas manos.",
      isSuperAdmin: true,
      canAccessAdminPanel: true,
      permissions: allPermissions(true),
    });
    const administradorId = await ensureRole("administrador", {
      description: "Acceso completo a todos los módulos. NO puede gestionar roles ni reasignar roles de otros admins.",
      isSuperAdmin: false,
      canAccessAdminPanel: true,
      permissions: allPermissions(true),
    });
    const operadorId = await ensureRole("operador", {
      description: "Solo lectura en todos los módulos.",
      isSuperAdmin: false,
      canAccessAdminPanel: true,
      permissions: readOnlyPermissions(),
    });

    // Self-heal de roles base: SIEMPRE reflejan RESOURCES actual. Necesario para que un
    // cambio de recursos (p.ej. renombrar/agregar) propague a los admins existentes; si no,
    // sus permisos quedarían con claves viejas y perderían acceso a los recursos nuevos.
    await payload.update({ collection: "roles", id: superAdminId, overrideAccess: true, data: { permissions: allPermissions(true) } as any });
    await payload.update({ collection: "roles", id: administradorId, overrideAccess: true, data: { permissions: allPermissions(true) } as any });
    await payload.update({ collection: "roles", id: operadorId, overrideAccess: true, data: { permissions: readOnlyPermissions() } as any });

    // Roles funcionales (estilo ERP). Idempotentes: si el cliente los editó, no se pisan.
    await ensureRole("finanzas", {
      description: "Finanzas: CxP, pagos, retenciones. Lectura de ventas/compras.",
      isSuperAdmin: false, canAccessAdminPanel: true,
      menuVisibility: menu({ showFinance: true, showSales: true, showPurchasing: true, showUtils: true }),
      permissions: perms({ finance: "full", sales: "read", purchasing: "read", config: "read", catalog: "read", customers: "read" }),
    });
    await ensureRole("inventario", {
      description: "Inventario: catálogo, lotes, movimientos, ajustes, traslados.",
      isSuperAdmin: false, canAccessAdminPanel: true,
      menuVisibility: menu({ showInventory: true, showUtils: true }),
      permissions: perms({ inventory: "full", catalog: "full", config: "read", purchasing: "read" }),
    });
    await ensureRole("compras", {
      description: "Compras: proveedores, O.C., recepciones, compras. Lectura de inventario/finanzas.",
      isSuperAdmin: false, canAccessAdminPanel: true,
      menuVisibility: menu({ showPurchasing: true, showInventory: true, showUtils: true }),
      permissions: perms({ purchasing: "full", inventory: "read", finance: "read", catalog: "read", config: "read" }),
    });
    await ensureRole("ventas", {
      description: "Ventas: órdenes, clientes, cupones, facturas. Lectura de catálogo/inventario.",
      isSuperAdmin: false, canAccessAdminPanel: true,
      menuVisibility: menu({ showSales: true, showUtils: true }),
      permissions: perms({ sales: "full", customers: "full", catalog: "read", inventory: "read", config: "read" }),
    });

    // Admins sin rol (migración), más antiguos primero
    const orphans = await payload.find({
      collection: "admins",
      where: { role: { exists: false } },
      sort: "createdAt",
      limit: 1000,
      overrideAccess: true,
    });
    if (orphans.totalDocs === 0) return;

    // ¿Ya hay algún super-admin asignado? Si no, hay que designar uno.
    const existingSuper = await payload.find({
      collection: "admins",
      where: { role: { equals: superAdminId } },
      limit: 1,
      overrideAccess: true,
    });
    let needSuper = existingSuper.totalDocs === 0;

    // Elegir a quién promover: SUPER_ADMIN_EMAIL o el más antiguo
    const wantedEmail = (process.env.SUPER_ADMIN_EMAIL || "").trim().toLowerCase();
    let superPickId: string | null = null;
    if (needSuper) {
      const byEmail = wantedEmail ? orphans.docs.find((a: any) => String(a.email).toLowerCase() === wantedEmail) : null;
      superPickId = String((byEmail || orphans.docs[0]).id);
    }

    let promoted = "";
    for (const admin of orphans.docs) {
      const isSuper = needSuper && String(admin.id) === superPickId;
      await payload.update({ collection: "admins", id: admin.id, overrideAccess: true, data: { role: isSuper ? superAdminId : administradorId } });
      if (isSuper) promoted = (admin as any).email;
    }

    payload.logger.info(
      `[seedRoles] ${orphans.totalDocs} admin(s) migrados a "administrador"` +
        (promoted ? `; super-admin asignado a ${promoted}` : " (ya existía un super-admin)")
    );
    if (needSuper && !wantedEmail) {
      payload.logger.warn(`[seedRoles] super-admin asignado por defecto al admin más antiguo (${promoted}). Define SUPER_ADMIN_EMAIL para elegirlo explícitamente.`);
    }
  } catch (e) {
    console.error("[seedRoles] error:", e); // el seed jamás tumba el arranque
  }
}
