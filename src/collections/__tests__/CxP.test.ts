import CxP from '../CxP';

describe('CxP access', () => {
  const a = CxP.access as any;
  it('read/create/update requieren usuario', () => {
    expect(a.read({ req: { user: { id: 'u' } } })).toBe(true);
    expect(a.read({ req: { user: null } })).toBe(false);
    expect(a.create({ req: { user: { id: 'u' } } })).toBe(true);
    expect(a.update({ req: { user: null } })).toBe(false);
  });
  it('delete solo admins', () => {
    expect(a.delete({ req: { user: { collection: 'admins' } } })).toBe(true);
    expect(a.delete({ req: { user: { collection: 'users' } } })).toBe(false);
  });
  it('admin.hidden segun showFinance', () => {
    const h = (CxP.admin as any).hidden;
    expect(h({ user: { menuConfig: { showFinance: true } } })).toBe(false);
    expect(h({ user: {} })).toBe(true);
  });
});
