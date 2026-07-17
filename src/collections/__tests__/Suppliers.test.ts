import Suppliers from '../Suppliers';

describe('Suppliers', () => {
  it('importa con el slug correcto', () => {
    expect(Suppliers.slug).toBe('proveedores');
  });

  const a = Suppliers.access as any;
  it('read siempre permitido', () => {
    expect(a.read()).toBe(true);
  });
  it('create/update/delete requieren usuario', () => {
    expect(a.create({ req: { user: { id: 'u' } } })).toBe(true);
    expect(a.create({ req: { user: null } })).toBe(false);
    expect(a.update({ req: { user: { id: 'u' } } })).toBe(true);
    expect(a.delete({ req: { user: null } })).toBe(false);
  });

  it('admin.hidden segun showPurchasing', () => {
    const h = (Suppliers.admin as any).hidden;
    expect(h({ user: { menuConfig: { showPurchasing: true } } })).toBe(false);
    expect(h({ user: {} })).toBe(true);
  });
});
