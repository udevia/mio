import type { CollectionConfig } from "payload/types";

// El esquema de permisos previo a RBAC (access/legacy.ts) solo actúa con el kill switch
// apagado, así que este archivo recarga el módulo con RBAC_ENABLED=false.
describe("permisos previos a RBAC (withLegacyAccess)", () => {
  let mod: typeof import("../legacy");
  const col = (slug: string): CollectionConfig =>
    ({ slug, access: { read: () => true, create: () => true, update: () => true, delete: () => true }, admin: { useAsTitle: "x" }, fields: [] } as any);
  const run = (fn: any, user: any) => fn({ req: { user } } as any);

  beforeAll(() => {
    jest.resetModules();
    process.env.RBAC_ENABLED = "false";
    mod = require("../legacy");
  });

  afterAll(() => {
    process.env.RBAC_ENABLED = "true";
    jest.resetModules();
  });

  it("solo transforma las colecciones con flags viejos", async () => {
    const out = mod.withLegacyAccess([col("productos"), col("inventory-lots")]);
    expect(out[0].access!.update).not.toBe(true);
    // Sin regla: queda intacta (inventario lo sigue gateando el kill switch).
    expect(out[1].access!.update!({ req: {} } as any)).toBe(true);
  });

  it("un admin sin el grupo de permisos no puede escribir (el caso de los 17 de prod)", async () => {
    const [productos] = mod.withLegacyAccess([col("productos")]);
    const pelado = { collection: "admins" };
    expect(await run(productos.access!.create!, pelado)).toBe(false);
    expect(await run(productos.access!.update!, pelado)).toBe(false);
    expect(await run(productos.access!.delete!, pelado)).toBe(false);
  });

  it("respeta los flags en false y en true", async () => {
    const [productos] = mod.withLegacyAccess([col("productos")]);
    const user = { collection: "admins", products: { create: true, update: false, delete: true } };
    expect(await run(productos.access!.create!, user)).toBe(true);
    expect(await run(productos.access!.update!, user)).toBe(false);
    expect(await run(productos.access!.delete!, user)).toBe(true);
  });

  it("ordenes: admin permite salvo false explícito", async () => {
    const [ordenes] = mod.withLegacyAccess([col("ordenes")]);
    expect(await run(ordenes.access!.create!, { collection: "admins" })).toBe(true);
    expect(await run(ordenes.access!.create!, { collection: "admins", orders: { create: false } })).toBe(false);
    expect(await run(ordenes.access!.delete!, { collection: "admins" })).toBe(true);
  });

  it("NO gatea a los no-admins: delega al access del release (checkout del storefront)", async () => {
    // Los flags viejos vivían en el doc del ADMIN; el storefront y vendedores nunca los
    // tuvieron. Si la regla los gateara, el cliente no podría crear su pedido.
    const [ordenes, users] = mod.withLegacyAccess([col("ordenes"), col("users")]);
    expect(await run(ordenes.access!.create!, { collection: "users", id: "u1" })).toBe(true);
    expect(await run(ordenes.access!.update!, { collection: "vendedores" })).toBe(true);
    expect(await run(users.access!.read!, { collection: "vendedores" })).toBe(true);
  });

  it("sin access original y sin ser admin, deniega", async () => {
    const desnuda: any = { slug: "ordenes", fields: [] };
    const [ordenes] = mod.withLegacyAccess([desnuda]);
    expect(await run(ordenes.access!.create!, { collection: "users" })).toBe(false);
  });

  it("users/admins se gatean con el grupo `users`", async () => {
    const [users, admins] = mod.withLegacyAccess([col("users"), col("admins")]);
    expect(await run(users.access!.read!, { collection: "admins" })).toBe(false);
    expect(await run(users.access!.read!, { collection: "admins", users: { read: true } })).toBe(true);
    expect(await run(users.access!.update!, { collection: "admins", users: { update: true } })).toBe(true);
    expect(await run(users.access!.delete!, { collection: "admins", users: { delete: true } })).toBe(true);
    expect(await run(admins.access!.read!, { collection: "admins", users: { read: true } })).toBe(true);
    expect(await run(admins.access!.create!, { collection: "admins" })).toBe(false);
    expect(await run(admins.access!.delete!, { collection: "admins", users: { delete: true } })).toBe(true);
  });

  it("no revierte el filtro por dueño de direcciones/facturas", async () => {
    const [addresses, invoices] = mod.withLegacyAccess([col("addresses"), col("invoices")]);
    // `read` queda tal como lo declara la colección (ownReadOrStaff), no lo pisa la regla.
    expect(addresses.access!.read!({ req: {} } as any)).toBe(true);
    expect(invoices.access!.read!({ req: {} } as any)).toBe(true);
    expect(await run(addresses.access!.update!, { collection: "admins" })).toBe(false);
    expect(await run(invoices.access!.update!, { collection: "admins", invoices: { update: true } })).toBe(true);
  });

  it("no toca el menú: `admin.hidden` no puede leer menuConfig", async () => {
    // Payload le pasa a `hidden` el payload del JWT, sin menuConfig, así que replicar el
    // ocultado de v1.1.1 solo ocultaría las colecciones a todos. El filtrado real del menú
    // lo hace `access.read` vía /api/access.
    const entrada = [col("productos"), col("ordenes")];
    const out = mod.withLegacyAccess(entrada);
    expect(out[0].admin).toEqual(entrada[0].admin);
    expect(out[1].admin).toEqual(entrada[1].admin);
  });

  it("con RBAC activo es un no-op", () => {
    jest.resetModules();
    process.env.RBAC_ENABLED = "true";
    const conRbac: typeof import("../legacy") = require("../legacy");
    const cols = [col("productos")];
    expect(conRbac.withLegacyAccess(cols)).toBe(cols);
  });
});
