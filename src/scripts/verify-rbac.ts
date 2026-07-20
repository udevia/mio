/**
 * Verificación headless de RBAC contra Mongo LOCAL (no toca quality/prod).
 * Uso: MONGODB_URI="mongodb://127.0.0.1:27017/backend-loan" ts-node src/scripts/verify-rbac.ts
 * NO llama dotenv: usa exclusivamente el MONGODB_URI del entorno.
 */
process.env.PAYLOAD_SECRET = process.env.PAYLOAD_SECRET || "verify-local-dummy-secret";

import payload from "payload";
import path from "path";
import { seedRoles } from "../access/seedRoles";
import { userCan, userIsSuperAdmin } from "../access";

const assert = (cond: any, msg: string) => {
  if (!cond) throw new Error("FALLO: " + msg);
  console.log("  ✓ " + msg);
};

(async () => {
  const uri = process.env.MONGODB_URI || "";
  if (!uri.includes("127.0.0.1") && !uri.includes("localhost")) {
    throw new Error(`SEGURIDAD: MONGODB_URI no es local (${uri}). Abortando.`);
  }

  await payload.init({
    secret: process.env.PAYLOAD_SECRET as string,
    mongoURL: uri,
    local: true,
    configPath: path.resolve(__dirname, "../payload.config.ts"),
    onInit: () => {},
  } as any);

  console.log("\n[1] Seed de roles");
  await seedRoles();

  const roles = await payload.find({ collection: "roles", limit: 50, overrideAccess: true });
  const names = roles.docs.map((r: any) => r.name);
  console.log("  roles:", names.join(", "));
  assert(names.includes("super-admin"), "existe rol super-admin");
  assert(names.includes("operador"), "existe rol operador");

  const superRole: any = roles.docs.find((r: any) => r.isSuperAdmin);
  const operador: any = roles.docs.find((r: any) => r.name === "operador");

  console.log("\n[2] Admins con rol asignado");
  const admins = await payload.find({ collection: "admins", limit: 500, overrideAccess: true });
  const withRole = admins.docs.filter((a: any) => a.role);
  console.log(`  ${withRole.length}/${admins.totalDocs} admins con rol`);
  assert(withRole.length === admins.totalDocs, "todos los admins tienen rol tras seed");

  console.log("\n[3] Chequeos de permiso");
  const superUser = { collection: "admins", id: "x", role: superRole.id };
  const opUser = { collection: "admins", id: "y", role: operador.id };
  const clienteUser = { collection: "users", id: "z" };

  assert((await userIsSuperAdmin(superUser)) === true, "super-admin es superadmin");
  assert((await userCan(superUser, "inventory", "create")) === true, "super-admin puede inventory.create");
  assert((await userCan(opUser, "inventory", "read")) === true, "operador puede inventory.read");
  assert((await userCan(opUser, "inventory", "create")) === false, "operador NO puede inventory.create");
  assert((await userCan(clienteUser, "inventory", "read")) === false, "cliente (users) NO pasa por RBAC de admin");

  console.log("\n✅ TODO OK");
  process.exit(0);
})().catch((e) => {
  console.error("\n❌", e.message || e);
  process.exit(1);
});
