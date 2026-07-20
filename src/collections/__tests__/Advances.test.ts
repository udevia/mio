import Advances from '../Advances';

describe('Advances access', () => {
  const a = Advances.access as any;
  const SA = { collection: 'admins', role: { isSuperAdmin: true } };
  it('slug correcto', () => {
    expect(Advances.slug).toBe('anticipos-proveedores');
  });
  it('read/create/update requieren permiso', async () => {
    expect(await a.read({ req: { user: SA } })).toBe(true);
    expect(await a.read({ req: { user: null } })).toBe(false);
    expect(await a.update({ req: { user: SA } })).toBe(true);
  });
  it('delete solo admins', async () => {
    expect(await a.delete({ req: { user: SA } })).toBe(true);
    expect(await a.delete({ req: { user: { collection: 'users' } } })).toBe(false);
  });
});
