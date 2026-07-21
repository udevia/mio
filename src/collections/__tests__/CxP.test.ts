import CxP from '../CxP';

describe('CxP access', () => {
  const a = CxP.access as any;
  const SA = { collection: 'admins', role: { isSuperAdmin: true } };
  it('read/create/update requieren permiso', async () => {
    expect(await a.read({ req: { user: SA } })).toBe(true);
    expect(await a.read({ req: { user: null } })).toBe(false);
    expect(await a.create({ req: { user: SA } })).toBe(true);
    expect(await a.update({ req: { user: null } })).toBe(false);
  });
  it('delete solo admins', async () => {
    expect(await a.delete({ req: { user: SA } })).toBe(true);
    expect(await a.delete({ req: { user: { collection: 'users' } } })).toBe(false);
  });
});
