import POS from '../POS';

describe('globals/POS', () => {
  it('config básica', () => {
    expect(POS.slug).toBe('pos');
    expect(POS.label).toBe('Punto de Venta');
    expect(POS.fields[0].name).toBe('dummy');
  });

  const call = async (fn: any, user: any) => fn({ req: { user } } as any);

  it('vendedor sí; admin según ventas; user/anon no', async () => {
    expect(await call(POS.access!.read!, { collection: 'vendedores' })).toBe(true);
    expect(await call(POS.access!.read!, { collection: 'admins', role: { isSuperAdmin: true } })).toBe(true);
    expect(await call(POS.access!.read!, { collection: 'admins', role: { permissions: { sales: { read: true } } } })).toBe(true);
    expect(await call(POS.access!.read!, { collection: 'admins', role: { permissions: {} } })).toBe(false);
    expect(await call(POS.access!.read!, { collection: 'users' })).toBe(false);
    expect(await call(POS.access!.read!, undefined)).toBe(false);
    expect(await call(POS.access!.update!, { collection: 'vendedores' })).toBe(true);
    expect(await call(POS.access!.update!, { collection: 'admins', role: { permissions: { sales: { update: true } } } })).toBe(true);
    expect(await call(POS.access!.update!, { collection: 'users' })).toBe(false);
    expect(await call(POS.access!.update!, undefined)).toBe(false);
  });
});
