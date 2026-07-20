import Suppliers from '../Suppliers';

describe('Suppliers', () => {
  it('importa con el slug correcto', () => {
    expect(Suppliers.slug).toBe('proveedores');
  });

  const a = Suppliers.access as any;
  const SA = { collection: 'admins', role: { isSuperAdmin: true } };
  it('read requiere permiso de compras', async () => {
    expect(await a.read({ req: { user: SA } })).toBe(true);
    expect(await a.read({ req: { user: null } })).toBe(false);
  });
  it('create/update/delete requieren permiso', async () => {
    expect(await a.create({ req: { user: SA } })).toBe(true);
    expect(await a.create({ req: { user: null } })).toBe(false);
    expect(await a.update({ req: { user: SA } })).toBe(true);
    expect(await a.delete({ req: { user: null } })).toBe(false);
  });

  it('admin.hidden segun showPurchasing', () => {
    const h = (Suppliers.admin as any).hidden;
    expect(h({ user: { collection: 'admins', role: { menuVisibility: { showPurchasing: true } } } })).toBe(false);
    expect(h({ user: { collection: 'admins', role: { menuVisibility: { showPurchasing: false } } } })).toBe(true);
  });
});
