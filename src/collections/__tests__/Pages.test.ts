import Pages from '../Pages';

describe('Pages', () => {
  it('slug y campo title requerido', () => {
    expect(Pages.slug).toBe('paginas');
    expect(Pages.fields[0]).toMatchObject({ name: 'title', required: true });
  });

  it('access: read público, escritura según permisos del usuario', async () => {
    const { access } = Pages;
    expect(await access.read({ req: {} })).toBe(true);
    expect(await access.update({ req: { user: { collection: 'admins', role: { permissions: { catalog: { update: true } } } } } })).toBe(true);
    expect(await access.create({ req: { user: { collection: 'admins', role: { permissions: {} } } } })).toBe(false);
    expect(await access.delete({ req: { user: { collection: 'admins', role: { permissions: { catalog: { delete: true } } } } } })).toBe(true);
  });

  it('admin.hidden oculta si no hay permiso de utils', () => {
    expect(Pages.admin.hidden({ user: { collection: 'admins', role: { menuVisibility: { showUtils: false } } } })).toBe(true);
    expect(Pages.admin.hidden({ user: { collection: 'vendedores' } })).toBe(true);
  });
});
