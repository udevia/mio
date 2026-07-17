import Invoices from '../invoices';

describe('invoices access', () => {
  const { access } = Invoices;

  it('read siempre permite (público)', () => {
    expect(access.read({ req: { user: null } })).toBe(true);
    expect(access.read({ req: { user: { invoices: { read: false } } } })).toBe(true);
  });

  it('create permite guest checkout (sin usuario)', () => {
    expect(access.create({ req: null })).toBe(true);
    expect(access.create({ req: { user: null } })).toBe(true);
    expect(access.create({ req: { user: { invoices: {} } } })).toBe(true);
  });

  it('update/delete según permisos del usuario', () => {
    expect(access.update({ req: { user: { invoices: { update: true } } } })).toBe(true);
    expect(access.delete({ req: { user: {} } })).toBeUndefined();
  });

  it('el usuario es opcional (guests)', () => {
    const userField: any = Invoices.fields.find((f: any) => f.name === 'user');
    expect(userField.required).toBe(false);
  });
});
