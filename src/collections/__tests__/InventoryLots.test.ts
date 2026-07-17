import InventoryLots from '../InventoryLots';

describe('InventoryLots — access', () => {
  const acc = InventoryLots.access as any;

  it('read/create/update requieren usuario', () => {
    expect(acc.read({ req: { user: { id: 'u1' } } })).toBe(true);
    expect(acc.read({ req: { user: null } })).toBe(false);
    expect(acc.create({ req: { user: { id: 'u1' } } })).toBe(true);
    expect(acc.create({ req: { user: null } })).toBe(false);
    expect(acc.update({ req: { user: { id: 'u1' } } })).toBe(true);
    expect(acc.update({ req: { user: null } })).toBe(false);
  });

  it('delete solo para admins', () => {
    expect(acc.delete({ req: { user: { collection: 'admins' } } })).toBe(true);
    expect(acc.delete({ req: { user: { collection: 'vendedores' } } })).toBe(false);
    expect(acc.delete({ req: { user: null } })).toBe(false);
  });
});

describe('InventoryLots — admin.hidden', () => {
  it('oculta si el usuario no tiene showInventory', () => {
    const hidden = (InventoryLots.admin as any).hidden;
    expect(hidden({ user: { menuConfig: { showInventory: true } } })).toBe(false);
    expect(hidden({ user: { menuConfig: { showInventory: false } } })).toBe(true);
    expect(hidden({ user: null })).toBe(true);
  });
});
