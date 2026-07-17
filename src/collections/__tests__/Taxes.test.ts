import Taxes from '../Taxes';

describe('Taxes access', () => {
  const a = Taxes.access as any;
  it('read siempre permitido', () => {
    expect(a.read()).toBe(true);
  });
  it('create/update/delete solo admins', () => {
    expect(a.create({ req: { user: { collection: 'admins' } } })).toBe(true);
    expect(a.create({ req: { user: { collection: 'users' } } })).toBe(false);
    expect(a.update({ req: { user: { collection: 'admins' } } })).toBe(true);
    expect(a.delete({ req: { user: { collection: 'users' } } })).toBe(false);
  });
  it('slug correcto', () => {
    expect(Taxes.slug).toBe('taxes');
  });
});
