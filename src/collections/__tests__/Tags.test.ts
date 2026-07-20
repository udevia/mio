import Tags from '../Tags';
import { findField } from '../../__tests__/helpers';

describe('Tags', () => {
  it('slug formatSlug usa title', async () => {
    const hook = findField(Tags, 'slug').hooks.beforeChange[0];
    expect(await hook({ value: undefined, data: { title: 'Nuevo Ingreso' } })).toBe('nuevo-ingreso');
    expect(await hook({ value: 'keep', data: {} })).toBe('keep');
  });

  it('access: read público, escritura por permisos', async () => {
    const { access } = Tags;
    expect(await access.read({ req: {} })).toBe(true);
    expect(await access.create({ req: { user: { collection: 'admins', role: { permissions: { catalog: { create: true } } } } } })).toBe(true);
    expect(await access.delete({ req: { user: { collection: 'admins', role: { permissions: {} } } } })).toBe(false);
  });
});
