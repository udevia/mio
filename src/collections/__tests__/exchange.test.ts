import Exchange from '../exchange';

describe('exchange', () => {
  it('define slug y campos base', () => {
    expect(Exchange.slug).toBe('exchange');
    expect(Exchange.fields.map((f: any) => f.name)).toEqual(
      expect.arrayContaining(['name', 'price', 'specialPrice', 'is_active'])
    );
  });

  it('access: read público, escritura por permisos', async () => {
    const { access } = Exchange;
    expect(await access.read({ req: { user: null } })).toBe(true);
    expect(await access.update({ req: { user: { collection: 'admins', role: { permissions: { config: { update: true } } } } } })).toBe(true);
    expect(await access.create({ req: { user: { collection: 'admins', role: { permissions: {} } } } })).toBe(false);
  });

  it('admin.hidden oculta si no hay permiso de finanzas', () => {
    expect(Exchange.admin.hidden({ user: { collection: 'admins', role: { menuVisibility: { showFinance: false } } } })).toBe(true);
    expect(Exchange.admin.hidden({ user: { collection: 'admins', role: { menuVisibility: { showFinance: true } } } })).toBe(false);
  });
});
