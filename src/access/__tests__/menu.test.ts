import { hiddenByResource } from "../index";
import { withMenuVisibility } from "../applyMenu";

const h = (resource: any, user: any) => (hiddenByResource(resource) as any)({ user });

describe("hiddenByResource", () => {
  it("oculta a no-admins (fuera del panel) y muestra a super-admin", () => {
    expect(h("sales", { collection: "vendedores" })).toBe(true);
    expect(h("sales", { collection: "admins", role: { isSuperAdmin: true } })).toBe(false);
  });

  it("depende de permissions[recurso].read para admins normales", () => {
    expect(h("sales", { collection: "admins", role: { permissions: { sales: { read: true } } } })).toBe(false);
    expect(h("sales", { collection: "admins", role: { permissions: { sales: { read: false } } } })).toBe(true);
    expect(h("sales", { collection: "admins", role: { permissions: {} } })).toBe(true);
  });

  it("sin usuario o sin rol => no visible", () => {
    expect(h("sales", undefined)).toBe(false); // sin user Payload ya bloquea el panel
    expect(h("sales", { collection: "admins" })).toBe(false); // sin rol => oculto? -> role null => false (no hidden calc)
  });
});

describe("withMenuVisibility", () => {
  it("asigna group + hidden segun el recurso de la coleccion", () => {
    const [c] = withMenuVisibility([{ slug: "ordenes", admin: { useAsTitle: "number" }, fields: [] } as any]);
    expect((c.admin as any).group).toBe("Ventas");
    expect(typeof (c.admin as any).hidden).toBe("function");
    expect((c.admin as any).useAsTitle).toBe("number"); // preserva lo existente
  });

  it("deja intactas las colecciones sin recurso mapeado", () => {
    const input = { slug: "desconocida", admin: { useAsTitle: "x" }, fields: [] } as any;
    const [c] = withMenuVisibility([input]);
    expect(c).toBe(input);
  });
});
