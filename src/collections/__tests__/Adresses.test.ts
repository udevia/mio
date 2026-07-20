import Addresses from '../Adresses';

describe('Addresses', () => {
  it('slug y labels', () => {
    expect(Addresses.slug).toBe('addresses');
    expect(Addresses.labels).toEqual({ singular: 'dirección', plural: 'direcciones' });
  });

  const a = async (fn: any, req: any) => fn(req);

  it('read siempre true (público)', async () => {
    expect(await a(Addresses.access!.read!, { req: { user: undefined } })).toBe(true);
    expect(await a(Addresses.access!.read!, { req: { user: { collection: 'admins', role: { permissions: {} } } } })).toBe(true);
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

  it('hidden depende de showSales', () => {
    const hidden = Addresses.admin!.hidden as any;
    expect(hidden({ user: { collection: 'admins', role: { menuVisibility: { showSales: false } } } })).toBe(true);
    expect(hidden({ user: { collection: 'admins', role: { menuVisibility: { showSales: true } } } })).toBe(false);
  });
});
