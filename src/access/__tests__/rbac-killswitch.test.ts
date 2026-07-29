// Cubre el camino con RBAC APAGADO (el que sale en este release). El resto de la suite
// corre con RBAC_ENABLED=true (ver src/__tests__/setup-rbac.ts), así que acá se recarga
// el módulo con el flag en false.
describe("kill switch de RBAC (RBAC_ENABLED=false)", () => {
  let mod: typeof import("../index");
  const admin = { collection: "admins", id: "a1" };

  beforeAll(() => {
    jest.resetModules();
    process.env.RBAC_ENABLED = "false";
    mod = require("../index");
  });

  afterAll(() => {
    process.env.RBAC_ENABLED = "true";
    jest.resetModules();
  });

  it("no está activo", () => {
    expect(mod.RBAC_ENABLED).toBe(false);
  });

  it("cualquier admin puede todo, sin rol asignado", async () => {
    // Sin `role` en el doc: es el estado real de los admins de prod.
    expect(await mod.userCan(admin, "inventory", "update")).toBe(true);
    expect(await mod.userCan(admin, "system", "delete")).toBe(true);
    expect(await mod.userIsSuperAdmin(admin)).toBe(true);
  });

  it("los no-admins siguen fuera del backoffice", async () => {
    expect(await mod.userCan({ collection: "users" }, "sales", "read")).toBe(false);
    expect(await mod.userCan(undefined, "sales", "read")).toBe(false);
    expect(await mod.userIsSuperAdmin({ collection: "vendedores" })).toBe(false);
  });

  it("la contraseña temporal sigue bloqueando escrituras", async () => {
    const pending = { ...admin, mustChangePassword: true };
    expect(await mod.userCan(pending, "sales", "read")).toBe(true);
    expect(await mod.userCan(pending, "sales", "update")).toBe(false);
  });

  it("todo admin entra al panel (sin rol no queda bloqueado)", async () => {
    expect(await mod.canEnterAdminPanel({ req: { user: admin } } as any)).toBe(true);
    expect(await mod.canEnterAdminPanel({ req: { user: { collection: "users" } } } as any)).toBe(false);
    expect(await mod.canEnterAdminPanel({ req: {} } as any)).toBe(false);
  });

  it("el menú no se oculta por rol, pero los no-admins no lo ven", () => {
    const h = mod.hiddenByResource("sales");
    expect(h({ user: admin })).toBe(false);
    expect(h({ user: { collection: "users" } })).toBe(true);
    expect(h({ user: null })).toBe(false);
  });

  it("el filtro por dueño del storefront sigue vigente (fix de fuga de datos)", async () => {
    const read = mod.ownReadOrStaff("customers", "usedByUsers");
    expect(await read({ req: { user: null } } as any)).toBe(false);
    expect(await read({ req: { user: { collection: "users", id: "u1" } } } as any)).toEqual({
      usedByUsers: { equals: "u1" },
    });
    expect(await read({ req: { user: admin } } as any)).toBe(true);
  });
});
