import statusOrders from '../statusOrders';

describe('statusOrders', () => {
  it('define slug y campo name requerido', () => {
    expect(statusOrders.slug).toBe('status-orders');
    expect(statusOrders.fields[0]).toMatchObject({ name: 'name', required: true });
  });

  it('access: read público, resto según permisos del usuario', () => {
    const { access } = statusOrders;
    expect(access.read()).toBe(true);
    expect(access.update({ req: { user: { statusOrders: { update: true } } } })).toBe(true);
    expect(access.create({ req: { user: { statusOrders: { create: false } } } })).toBe(false);
    expect(access.delete({ req: { user: {} } })).toBeUndefined();
  });
});
