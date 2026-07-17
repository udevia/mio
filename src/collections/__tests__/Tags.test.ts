import Tags from '../Tags';
import { findField } from '../../__tests__/helpers';

describe('Tags', () => {
  it('slug formatSlug usa title', async () => {
    const hook = findField(Tags, 'slug').hooks.beforeChange[0];
    expect(await hook({ value: undefined, data: { title: 'Nuevo Ingreso' } })).toBe('nuevo-ingreso');
    expect(await hook({ value: 'keep', data: {} })).toBe('keep');
  });

  it('access: read público, escritura por permisos', () => {
    const { access } = Tags;
    expect(access.read()).toBe(true);
    expect(access.create({ req: { user: { tags: { create: true } } } })).toBe(true);
    expect(access.delete({ req: { user: {} } })).toBeUndefined();
  });
});
