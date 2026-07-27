import Addresses from '../Adresses';

describe('Addresses', () => {
  it('slug y labels', () => {
    expect(Addresses.slug).toBe('addresses');
    expect(Addresses.labels).toEqual({ singular: 'dirección', plural: 'direcciones' });
  });

  const a = async (fn: any, req: any) => fn(req);

  it('read: cliente solo lo suyo, staff todo, admin por rol, guest nada', async () => {
    // guest: nada (antes era público → fuga de PII)
    expect(await a(Addresses.access!.read!, { req: { user: undefined } })).toBe(false);
    // cliente del storefront: filtrado por dueño (Where scoped a su id)
    expect(await a(Addresses.access!.read!, { req: { user: { collection: 'users', id: 'u1' } } }))
      .toEqual({ usedByUsers: { equals: 'u1' } });
    // staff operativo: todo
    expect(await a(Addresses.access!.read!, { req: { user: { collection: 'vendedores', id: 'v1' } } })).toBe(true);
    // admin: por matriz de rol
    expect(await a(Addresses.access!.read!, { req: { user: { collection: 'admins', role: { permissions: { customers: { read: true } } } } } })).toBe(true);
    expect(await a(Addresses.access!.read!, { req: { user: { collection: 'admins', role: { permissions: {} } } } })).toBe(false);
  });

  it('create: guest permitido y con permisos', async () => {
    expect(await a(Addresses.access!.create!, { req: undefined })).toBe(true);
    expect(await a(Addresses.access!.create!, { req: { user: undefined } })).toBe(true);
    expect(await a(Addresses.access!.create!, { req: { user: { collection: 'admins', role: { permissions: { customers: { create: true } } } } } })).toBe(true);
  });

  it('update/delete leen permiso del usuario', async () => {
    expect(await a(Addresses.access!.update!, { req: { user: { collection: 'admins', role: { permissions: { customers: { update: true } } } } } })).toBe(true);
    expect(await a(Addresses.access!.delete!, { req: { user: { collection: 'admins', role: { permissions: {} } } } })).toBe(false);
  });

});
