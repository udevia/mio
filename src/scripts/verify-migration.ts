/**
 * Verifica la migración de roles (LOCAL): orfaniza los admins, corre seedRoles
 * y comprueba que quede 1 super-admin + resto administrador.
 */
process.env.PAYLOAD_SECRET = process.env.PAYLOAD_SECRET || "verify-local-dummy-secret";
process.env.SUPER_ADMIN_EMAIL = process.env.SUPER_ADMIN_EMAIL || "e2e-super@test.local";
import payload from "payload";
import path from "path";
import { seedRoles } from "../access/seedRoles";

(async () => {
  const uri = process.env.MONGODB_URI || "";
  if (!uri.includes("127.0.0.1") && !uri.includes("localhost")) throw new Error(`SEGURIDAD: MONGODB_URI no es local (${uri}).`);
  await payload.init({ secret: process.env.PAYLOAD_SECRET as string, mongoURL: uri, local: true, configPath: path.resolve(__dirname, "../payload.config.ts"), onInit: () => {} } as any);

  const Admin = (payload as any).collections["admins"].Model;
  await Admin.updateMany({}, { $unset: { role: "" } }); // orfanizar todos
  console.log("admins orfanizados. SUPER_ADMIN_EMAIL =", process.env.SUPER_ADMIN_EMAIL);

  await seedRoles();

  const roles = await payload.find({ collection: "roles", limit: 50, overrideAccess: true });
  const superId = String((roles.docs.find((r: any) => r.isSuperAdmin) || {}).id);
  const admins = await payload.find({ collection: "admins", limit: 500, overrideAccess: true, depth: 0 });
  const supers = admins.docs.filter((a: any) => String(a.role) === superId);
  const others = admins.docs.filter((a: any) => String(a.role) !== superId);

  console.log(`\ntotal admins: ${admins.totalDocs}`);
  console.log(`super-admin: ${supers.length} → ${supers.map((a: any) => a.email).join(", ")}`);
  console.log(`administrador (u otro): ${others.length}`);
  console.log(supers.length === 1 ? "✅ exactamente 1 super-admin" : `❌ hay ${supers.length} super-admins`);
  process.exit(0);
})().catch((e) => { console.error("ERROR:", e.message || e); process.exit(1); });
