import AuditLogs from "../AuditLogs";

describe("AuditLogs", () => {
  const a = async (fn: any, u: any) => fn({ req: { user: u } });
  const superAdmin = { collection: "admins", role: { isSuperAdmin: true } };
  const lector = { collection: "admins", role: { permissions: { system: { read: true } } } };

  it("slug y campos base", () => {
    expect(AuditLogs.slug).toBe("audit-logs");
    expect(AuditLogs.fields.some((f: any) => f.name === "changes")).toBe(true);
    expect(AuditLogs.fields.some((f: any) => f.name === "operation")).toBe(true);
  });

  it("inmutable: create/update = false", async () => {
    expect(await a(AuditLogs.access!.create!, superAdmin)).toBe(false);
    expect(await a(AuditLogs.access!.update!, superAdmin)).toBe(false);
  });

  it("read con permiso admin.read; delete solo super-admin", async () => {
    expect(await a(AuditLogs.access!.read!, lector)).toBe(true);
    expect(await a(AuditLogs.access!.read!, { collection: "admins", role: { permissions: {} } })).toBe(false);
    expect(await a(AuditLogs.access!.delete!, superAdmin)).toBe(true);
    expect(await a(AuditLogs.access!.delete!, lector)).toBe(false);
  });
});
