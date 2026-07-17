import Addresses from '../Adresses';

describe('Addresses', () => {
  it('slug y labels', () => {
    expect(Addresses.slug).toBe('addresses');
    expect(Addresses.labels).toEqual({ singular: 'dirección', plural: 'direcciones' });
  });

  const a = (fn: any, req: any) => fn(req);

  it('read siempre true (público)', () => {
    expect(a(Addresses.access!.read!, { req: { user: undefined } })).toBe(true);
    expect(a(Addresses.access!.read!, { req: { user: { addresses: { read: false } } } })).toBe(true);
  });

  it('create: guest permitido y con permisos', () => {
    expect(a(Addresses.access!.create!, { req: undefined })).toBe(true);
    expect(a(Addresses.access!.create!, { req: { user: undefined } })).toBe(true);
    expect(a(Addresses.access!.create!, { req: { user: { addresses: { create: true } } } })).toBe(true);
  });

  it('update/delete leen permiso del usuario', () => {
    expect(a(Addresses.access!.update!, { req: { user: { addresses: { update: true } } } })).toBe(true);
    expect(a(Addresses.access!.delete!, { req: { user: { addresses: { delete: false } } } })).toBe(false);
  });

  it('hidden depende de showSales', () => {
    const hidden = Addresses.admin!.hidden as any;
    expect(hidden({ user: {} })).toBe(true);
    expect(hidden({ user: { menuConfig: { showSales: true } } })).toBe(false);
  });
});
