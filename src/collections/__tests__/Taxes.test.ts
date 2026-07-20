import Taxes from '../Taxes';

describe('Taxes access', () => {
  const a = Taxes.access as any;
  it('read siempre permitido', async () => {
    expect(await a.read({ req: {} })).toBe(true);
  });
  it('create/update/delete solo admins', async () => {
    expect(await a.create({ req: { user: { collection: 'admins', role: { isSuperAdmin: true } } } })).toBe(true);
    expect(await a.create({ req: { user: { collection: 'users' } } })).toBe(false);
    expect(await a.update({ req: { user: { collection: 'admins', role: { isSuperAdmin: true } } } })).toBe(true);
    expect(await a.delete({ req: { user: { collection: 'users' } } })).toBe(false);
  });
  it('slug correcto', () => {
    expect(Taxes.slug).toBe('taxes');
  });
});
