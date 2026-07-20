import InventoryLots from '../InventoryLots';

describe('InventoryLots — access', () => {
  const acc = InventoryLots.access as any;
  const SA = { collection: 'admins', role: { isSuperAdmin: true } };

  it('read/create/update requieren permiso', async () => {
    expect(await acc.read({ req: { user: SA } })).toBe(true);
    expect(await acc.read({ req: { user: null } })).toBe(false);
    expect(await acc.create({ req: { user: SA } })).toBe(true);
    expect(await acc.create({ req: { user: null } })).toBe(false);
    expect(await acc.update({ req: { user: SA } })).toBe(true);
    expect(await acc.update({ req: { user: null } })).toBe(false);
  });

  it('delete solo para admins', async () => {
    expect(await acc.delete({ req: { user: SA } })).toBe(true);
    expect(await acc.delete({ req: { user: { collection: 'vendedores' } } })).toBe(false);
    expect(await acc.delete({ req: { user: null } })).toBe(false);
  });
});

describe('InventoryLots — admin.hidden', () => {
  it('oculta si el usuario no tiene showInventory', () => {
    const hidden = (InventoryLots.admin as any).hidden;
    expect(hidden({ user: { collection: 'admins', role: { menuVisibility: { showInventory: true } } } })).toBe(false);
    expect(hidden({ user: { collection: 'admins', role: { menuVisibility: { showInventory: false } } } })).toBe(true);
    expect(hidden({ user: { collection: 'vendedores' } })).toBe(true);
  });
});
