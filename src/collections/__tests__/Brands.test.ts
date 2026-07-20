import Brands from '../Brands';

describe('Brands access', () => {
  const { access } = Brands;

  it('read público', async () => {
    expect(await access.read({ req: {} })).toBe(true);
  });

  it('create/update requieren permiso de catálogo', async () => {
    expect(await access.create({ req: { user: { collection: 'admins', role: { permissions: { catalog: { create: true } } } } } })).toBe(true);
    expect(await access.create({ req: { user: null } })).toBe(false);
    expect(await access.update({ req: { user: { collection: 'admins', role: { permissions: { catalog: { update: true } } } } } })).toBe(true);
  });

  it('delete solo con permiso', async () => {
    expect(await access.delete({ req: { user: { collection: 'admins', role: { isSuperAdmin: true } } } })).toBe(true);
    expect(await access.delete({ req: { user: { collection: 'users' } } })).toBe(false);
  });

  it('name es único y requerido', () => {
    const name: any = Brands.fields.find((f: any) => f.name === 'name');
    expect(name).toMatchObject({ required: true, unique: true });
  });
});
