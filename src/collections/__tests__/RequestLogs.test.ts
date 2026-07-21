import RequestLogs from "../RequestLogs";

describe("RequestLogs", () => {
  const a = async (fn: any, u: any) => fn({ req: { user: u } });
  const superAdmin = { collection: "admins", role: { isSuperAdmin: true } };
  const lector = { collection: "admins", role: { permissions: { system: { read: true } } } };

  it("slug y campos base", () => {
    expect(RequestLogs.slug).toBe("request-logs");
    expect(RequestLogs.fields.some((f: any) => f.name === "statusCode")).toBe(true);
    expect(RequestLogs.fields.some((f: any) => f.name === "durationMs")).toBe(true);
  });

  it("inmutable: create/update = false", async () => {
    expect(await a(RequestLogs.access!.create!, superAdmin)).toBe(false);
    expect(await a(RequestLogs.access!.update!, superAdmin)).toBe(false);
  });

  it("read con permiso admin.read; delete solo super-admin", async () => {
    expect(await a(RequestLogs.access!.read!, lector)).toBe(true);
    expect(await a(RequestLogs.access!.read!, { collection: "admins", role: { permissions: {} } })).toBe(false);
    expect(await a(RequestLogs.access!.delete!, superAdmin)).toBe(true);
    expect(await a(RequestLogs.access!.delete!, lector)).toBe(false);
  });
});
