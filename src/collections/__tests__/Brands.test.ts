import Brands from '../Brands';

describe('Brands access', () => {
  const { access } = Brands;

  it('read público', () => {
    expect(access.read()).toBe(true);
  });

  it('create/update requieren usuario autenticado', () => {
    expect(access.create({ req: { user: { id: '1' } } })).toBe(true);
    expect(access.create({ req: { user: null } })).toBe(false);
    expect(access.update({ req: { user: { id: '1' } } })).toBe(true);
  });

  it('delete solo admins', () => {
    expect(access.delete({ req: { user: { collection: 'admins' } } })).toBe(true);
    expect(access.delete({ req: { user: { collection: 'users' } } })).toBe(false);
  });

  it('name es único y requerido', () => {
    const name: any = Brands.fields.find((f: any) => f.name === 'name');
    expect(name).toMatchObject({ required: true, unique: true });
  });
});
