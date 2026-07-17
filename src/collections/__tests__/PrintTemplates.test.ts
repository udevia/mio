import PrintTemplates from '../PrintTemplates';
import ReportTemplates from '../ReportTemplates';

const a = (fn: any, user: any) => fn({ req: { user } });

describe('PrintTemplates access', () => {
  it('slug', () => expect(PrintTemplates.slug).toBe('print-templates'));
  it('read requiere usuario', () => {
    expect(a(PrintTemplates.access!.read!, undefined)).toBe(false);
    expect(a(PrintTemplates.access!.read!, { collection: 'vendedores' })).toBe(true);
  });
  it('write solo admins', () => {
    expect(a(PrintTemplates.access!.create!, { collection: 'vendedores' })).toBe(false);
    expect(a(PrintTemplates.access!.update!, { collection: 'admins' })).toBe(true);
    expect(a(PrintTemplates.access!.delete!, { collection: 'admins' })).toBe(true);
  });
  it('hidden depende de showUtils', () => {
    const hidden = PrintTemplates.admin!.hidden as any;
    expect(hidden({ user: {} })).toBe(true);
    expect(hidden({ user: { menuConfig: { showUtils: true } } })).toBe(false);
  });
});

describe('ReportTemplates access', () => {
  it('slug', () => expect(ReportTemplates.slug).toBe('report-templates'));
  it('read requiere usuario', () => {
    expect(a(ReportTemplates.access!.read!, undefined)).toBe(false);
    expect(a(ReportTemplates.access!.read!, { collection: 'admins' })).toBe(true);
  });
  it('write solo admins', () => {
    expect(a(ReportTemplates.access!.create!, { collection: 'vendedores' })).toBe(false);
    expect(a(ReportTemplates.access!.update!, { collection: 'admins' })).toBe(true);
    expect(a(ReportTemplates.access!.delete!, { collection: 'admins' })).toBe(true);
  });
});
