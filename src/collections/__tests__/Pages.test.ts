import Pages from '../Pages';

describe('Pages', () => {
  it('slug y campo title requerido', () => {
    expect(Pages.slug).toBe('paginas');
    expect(Pages.fields[0]).toMatchObject({ name: 'title', required: true });
  });

  it('access: read público, escritura según permisos del usuario', () => {
    const { access } = Pages;
    expect(access.read()).toBe(true);
    expect(access.update({ req: { user: { pages: { update: true } } } })).toBe(true);
    expect(access.create({ req: { user: { pages: { create: false } } } })).toBe(false);
    expect(access.delete({ req: { user: { pages: { delete: true } } } })).toBe(true);
  });

  it('admin.hidden oculta si no hay permiso de utils', () => {
    expect(Pages.admin.hidden({ user: { menuConfig: { showUtils: false } } })).toBe(true);
    expect(Pages.admin.hidden({ user: {} })).toBe(true);
  });
});
