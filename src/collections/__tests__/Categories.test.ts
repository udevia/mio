import Categories from '../Categories';
import { findField } from '../../__tests__/helpers';

describe('Categories', () => {
  it('slug formatSlug convierte name a kebab-case', async () => {
    const hook = findField(Categories, 'slug').hooks.beforeChange[0];
    expect(await hook({ value: undefined, data: { name: 'Bebidas Frías' } })).toBe('bebidas-frías');
    expect(await hook({ value: 'x', data: {} })).toBe('x');
  });

  it('access: read público, escritura por permisos', async () => {
    const { access } = Categories;
    expect(await access.read({ req: {} })).toBe(true);
    expect(await access.create({ req: { user: { collection: 'admins', role: { permissions: { catalog: { create: true } } } } } })).toBe(true);
    expect(await access.update({ req: { user: { collection: 'admins', role: { permissions: {} } } } })).toBe(false);
  });

  it('admin.hidden oculta si no hay permiso de inventario', () => {
    expect(Categories.admin.hidden({ user: { collection: 'admins', role: { menuVisibility: { showInventory: false } } } })).toBe(true);
  });
});
