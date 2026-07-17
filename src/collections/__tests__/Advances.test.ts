import Advances from '../Advances';

describe('Advances access', () => {
  const a = Advances.access as any;
  it('slug correcto', () => {
    expect(Advances.slug).toBe('anticipos-proveedores');
  });
  it('read/create/update requieren usuario', () => {
    expect(a.read({ req: { user: { id: 'u' } } })).toBe(true);
    expect(a.read({ req: { user: null } })).toBe(false);
    expect(a.update({ req: { user: { id: 'u' } } })).toBe(true);
  });
  it('delete solo admins', () => {
    expect(a.delete({ req: { user: { collection: 'admins' } } })).toBe(true);
    expect(a.delete({ req: { user: { collection: 'users' } } })).toBe(false);
  });
});
