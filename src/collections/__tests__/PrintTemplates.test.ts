import PrintTemplates from '../PrintTemplates';
import ReportTemplates from '../ReportTemplates';

const a = async (fn: any, user: any) => fn({ req: { user } });
const superAdmin = { collection: 'admins', role: { isSuperAdmin: true } };

describe('PrintTemplates access', () => {
  it('slug', () => expect(PrintTemplates.slug).toBe('print-templates'));
  it('read requiere usuario', async () => {
    expect(await a(PrintTemplates.access!.read!, undefined)).toBe(false);
    expect(await a(PrintTemplates.access!.read!, { collection: 'vendedores' })).toBe(true);
  });
  it('write solo admins', async () => {
    expect(await a(PrintTemplates.access!.create!, { collection: 'vendedores' })).toBe(false);
    expect(await a(PrintTemplates.access!.update!, superAdmin)).toBe(true);
    expect(await a(PrintTemplates.access!.delete!, superAdmin)).toBe(true);
  });
});

describe('ReportTemplates access', () => {
  it('slug', () => expect(ReportTemplates.slug).toBe('report-templates'));
  it('read requiere usuario; admin gateado por config', async () => {
    expect(await a(ReportTemplates.access!.read!, undefined)).toBe(false);
    expect(await a(ReportTemplates.access!.read!, { collection: 'vendedores' })).toBe(true);
    expect(await a(ReportTemplates.access!.read!, superAdmin)).toBe(true);
    expect(await a(ReportTemplates.access!.read!, { collection: 'admins', role: { permissions: {} } })).toBe(false);
  });
  it('write solo admins', async () => {
    expect(await a(ReportTemplates.access!.create!, { collection: 'vendedores' })).toBe(false);
    expect(await a(ReportTemplates.access!.update!, superAdmin)).toBe(true);
    expect(await a(ReportTemplates.access!.delete!, superAdmin)).toBe(true);
  });
});
