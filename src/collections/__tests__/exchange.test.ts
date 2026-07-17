import Exchange from '../exchange';

describe('exchange', () => {
  it('define slug y campos base', () => {
    expect(Exchange.slug).toBe('exchange');
    expect(Exchange.fields.map((f: any) => f.name)).toEqual(
      expect.arrayContaining(['name', 'price', 'specialPrice', 'is_active'])
    );
  });

  it('access: read público, escritura por permisos', () => {
    const { access } = Exchange;
    expect(access.read({ req: { user: null } })).toBe(true);
    expect(access.update({ req: { user: { exchange: { update: true } } } })).toBe(true);
    expect(access.create({ req: { user: {} } })).toBeUndefined();
  });

  it('admin.hidden oculta si no hay permiso de finanzas', () => {
    expect(Exchange.admin.hidden({ user: { menuConfig: { showFinance: false } } })).toBe(true);
    expect(Exchange.admin.hidden({ user: { menuConfig: { showFinance: true } } })).toBe(false);
  });
});
