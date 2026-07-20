import statusOrders from '../statusOrders';

describe('statusOrders', () => {
  it('define slug y campo name requerido', () => {
    expect(statusOrders.slug).toBe('status-orders');
    expect(statusOrders.fields[0]).toMatchObject({ name: 'name', required: true });
  });

  it('access: read público, resto según permisos del usuario', async () => {
    const { access } = statusOrders;
    expect(await access.read({ req: {} })).toBe(true);
    expect(await access.update({ req: { user: { collection: 'admins', role: { permissions: { sales: { update: true } } } } } })).toBe(true);
    expect(await access.create({ req: { user: { collection: 'admins', role: { permissions: {} } } } })).toBe(false);
    expect(await access.delete({ req: { user: { collection: 'admins', role: { permissions: {} } } } })).toBe(false);
  });
});
