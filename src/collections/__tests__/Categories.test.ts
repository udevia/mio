import Categories from '../Categories';
import { findField } from '../../__tests__/helpers';

describe('Categories', () => {
  it('slug formatSlug convierte name a kebab-case', async () => {
    const hook = findField(Categories, 'slug').hooks.beforeChange[0];
    expect(await hook({ value: undefined, data: { name: 'Bebidas Frías' } })).toBe('bebidas-frías');
    expect(await hook({ value: 'x', data: {} })).toBe('x');
  });

  it('access: read público, escritura por permisos', () => {
    const { access } = Categories;
    expect(access.read()).toBe(true);
    expect(access.create({ req: { user: { categories: { create: true } } } })).toBe(true);
    expect(access.update({ req: { user: {} } })).toBeUndefined();
  });

  it('admin.hidden oculta si no hay permiso de inventario', () => {
    expect(Categories.admin.hidden({ user: { menuConfig: { showInventory: false } } })).toBe(true);
  });
});
