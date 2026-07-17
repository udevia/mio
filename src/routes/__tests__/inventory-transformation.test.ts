jest.mock('payload', () => ({
  __esModule: true,
  default: { find: jest.fn(), findByID: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
}));

import router from '../inventory-transformation';
import payload from 'payload';

function getHandler(r: any, method: string, routePath: string) {
  const layer = r.stack.find(
    (l: any) => l.route && l.route.path === routePath && l.route.methods[method]
  );
  if (!layer) throw new Error(`no handler ${method} ${routePath}`);
  const stack = layer.route.stack;
  return stack[stack.length - 1].handle;
}
function makeRes() {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}
const p = payload as any;
const admin = { user: { id: 'a1', collection: 'admins' } };

beforeEach(() => {
  p.find.mockReset().mockResolvedValue({ docs: [] });
  p.findByID.mockReset().mockResolvedValue(null);
  p.create.mockReset().mockResolvedValue({ id: 'o1' });
  p.update.mockReset().mockResolvedValue({ id: 'o1' });
  p.delete.mockReset().mockResolvedValue({});
});

describe('GET /suggestions', () => {
  const h = getHandler(router, 'get', '/suggestions');

  it('403 si no es admin/supervisor', async () => {
    const res = makeRes();
    await h({ user: { collection: 'users' } }, res);
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('200 con lista vacía si no hay productos unidad', async () => {
    p.find.mockResolvedValue({ docs: [] });
    const res = makeRes();
    await h({ ...admin }, res);
    expect(res.json).toHaveBeenCalledWith({ suggestions: [] });
  });

  it('500 si find falla', async () => {
    p.find.mockRejectedValue(new Error('boom'));
    const res = makeRes();
    await h({ ...admin }, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});

describe('POST /save-draft', () => {
  const h = getHandler(router, 'post', '/save-draft');

  it('403 sin permisos', async () => {
    const res = makeRes();
    await h({ user: null, body: {} }, res);
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('camino feliz crea la orden', async () => {
    const res = makeRes();
    await h(
      { ...admin, body: { items: [{ unitId: 'u', bulkId: 'b', qtyToTransform: 1, unitsPerBulto: 6 }], notes: 'n' } },
      res
    );
    expect(p.create).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'transformation-orders' })
    );
    expect(res.json).toHaveBeenCalledWith({ success: true, orderId: 'o1' });
  });
});

describe('POST /execute', () => {
  const h = getHandler(router, 'post', '/execute');

  it('403 sin permisos', async () => {
    const res = makeRes();
    await h({ user: null, body: {} }, res);
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('400 si transformations no es array', async () => {
    const res = makeRes();
    await h({ ...admin, body: {} }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('camino feliz con fallback sin lotes', async () => {
    p.create.mockResolvedValue({ id: 'mov', lotDetails: [] });
    const res = makeRes();
    await h(
      { ...admin, body: { transformations: [{ bulkId: 'b', unitId: 'u', qtyToTransform: 2, unitsPerBulto: 6 }] } },
      res
    );
    // salida de bulto + entrada de unidades (fallback) = 2 creates de movimientos
    expect(p.create).toHaveBeenCalledTimes(2);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });
});

describe('GET /orders y /manual-search', () => {
  it('orders devuelve docs', async () => {
    p.find.mockResolvedValue({ docs: [{ id: 'o1' }] });
    const res = makeRes();
    await getHandler(router, 'get', '/orders')({ query: {} }, res);
    expect(res.json).toHaveBeenCalledWith({ orders: [{ id: 'o1' }] });
  });

  it('manual-search sin q devuelve vacío', async () => {
    const res = makeRes();
    await getHandler(router, 'get', '/manual-search')({ query: {} }, res);
    expect(res.json).toHaveBeenCalledWith({ docs: [] });
  });

  it('manual-search con q consulta productos', async () => {
    p.find.mockResolvedValue({ docs: [{ id: 'p1' }] });
    const res = makeRes();
    await getHandler(router, 'get', '/manual-search')({ query: { q: 'ace' } }, res);
    expect(res.json).toHaveBeenCalledWith({ docs: [{ id: 'p1' }] });
  });
});

describe('DELETE /order/:id', () => {
  const h = getHandler(router, 'delete', '/order/:id');

  it('403 sin permisos', async () => {
    const res = makeRes();
    await h({ user: null, params: { id: 'o1' } }, res);
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('camino feliz elimina', async () => {
    const res = makeRes();
    await h({ ...admin, params: { id: 'o1' } }, res);
    expect(p.delete).toHaveBeenCalledWith({ collection: 'transformation-orders', id: 'o1' });
    expect(res.json).toHaveBeenCalledWith({ success: true });
  });
});
