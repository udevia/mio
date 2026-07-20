/**
 * Crea roles + admins de prueba en Mongo LOCAL para E2E del panel (no toca quality/prod).
 * MONGODB_URI local obligatorio.
 */
process.env.PAYLOAD_SECRET = process.env.PAYLOAD_SECRET || "verify-local-dummy-secret";
import payload from "payload";
import path from "path";
import { RESOURCES } from "../access";

const perms = (obj: Record<string, string[]>) =>
  Object.fromEntries(
    RESOURCES.map((r) => [
      r,
      {
        create: (obj[r] || []).includes("create"),
        read: (obj[r] || []).includes("read"),
        update: (obj[r] || []).includes("update"),
        delete: (obj[r] || []).includes("delete"),
      },
    ])
  );

(async () => {
  const uri = process.env.MONGODB_URI || "";
  if (!uri.includes("127.0.0.1") && !uri.includes("localhost")) throw new Error(`SEGURIDAD: MONGODB_URI no es local (${uri}).`);
  await payload.init({ secret: process.env.PAYLOAD_SECRET as string, mongoURL: uri, local: true, configPath: path.resolve(__dirname, "../payload.config.ts"), onInit: () => {} } as any);

  const upsertRole = async (data: any) => {
    const ex = await payload.find({ collection: "roles", where: { name: { equals: data.name } }, overrideAccess: true });
    if (ex.totalDocs > 0) { await payload.update({ collection: "roles", id: ex.docs[0].id, overrideAccess: true, data }); return String(ex.docs[0].id); }
    const r = await payload.create({ collection: "roles", overrideAccess: true, data }); return String(r.id);
  };
  const upsertAdmin = async (email: string, roleId: string) => {
    const ex = await payload.find({ collection: "admins", where: { email: { equals: email } }, overrideAccess: true });
    if (ex.totalDocs > 0) await payload.update({ collection: "admins", id: ex.docs[0].id, overrideAccess: true, data: { role: roleId, password: "Test1234!" } as any });
    else await payload.create({ collection: "admins", overrideAccess: true, data: { email, password: "Test1234!", name: email.split("@")[0], role: roleId } as any });
    console.log(`admin ${email} -> rol ${roleId}`);
  };

  // Rol granular: solo compras (rwc), menú solo Compras, con acceso al panel
  const comprasRole = await upsertRole({
    name: "compras-only",
    description: "Solo módulo de compras (E2E)",
    isSuperAdmin: false,
    canAccessAdminPanel: true,
    menuVisibility: { showInventory: false, showSales: false, showPurchasing: true, showFinance: false, showAI: false, showUtils: false, showAdmin: false },
    permissions: perms({ purchasing: ["read", "create", "update"] }),
  });

  // Rol sin acceso al panel (gate canAccessAdminPanel)
  const sinPanelRole = await upsertRole({
    name: "sin-panel",
    description: "No puede entrar al panel (E2E)",
    isSuperAdmin: false,
    canAccessAdminPanel: false,
    permissions: perms({ catalog: ["read"] }),
  });

  await upsertAdmin("e2e-compras@test.local", comprasRole);
  await upsertAdmin("e2e-sinpanel@test.local", sinPanelRole);
  console.log("LISTO. Password: Test1234!");
  process.exit(0);
})().catch((e) => { console.error("ERROR:", e.message || e); process.exit(1); });
