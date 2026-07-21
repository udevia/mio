import Invoices from '../invoices';

describe('invoices access', () => {
  const { access } = Invoices;

  it('read: público para storefront, gateado por rol para admins', async () => {
    expect(await access.read({ req: { user: null } })).toBe(true);
    expect(await access.read({ req: { user: { collection: 'admins', role: { permissions: { sales: { read: true } } } } } })).toBe(true);
    expect(await access.read({ req: { user: { collection: 'admins', role: { permissions: {} } } } })).toBe(false);
  });

  it('create permite guest checkout (sin usuario)', async () => {
    expect(await access.create({ req: null })).toBe(true);
    expect(await access.create({ req: { user: null } })).toBe(true);
    expect(await access.create({ req: { user: { collection: 'users' } } })).toBe(true);
  });

  it('update/delete según permisos del usuario', async () => {
    expect(await access.update({ req: { user: { collection: 'admins', role: { permissions: { sales: { update: true } } } } } })).toBe(true);
    expect(await access.delete({ req: { user: { collection: 'admins', role: { permissions: {} } } } })).toBe(false);
  });

  it('el usuario es opcional (guests)', () => {
    const userField: any = Invoices.fields.find((f: any) => f.name === 'user');
    expect(userField.required).toBe(false);
  });
});
