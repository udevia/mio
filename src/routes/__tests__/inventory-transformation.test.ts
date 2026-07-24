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

  // Models crudos usados por el lock pending→processing y las compensaciones
  const setModels = (opts: { lockOk?: boolean } = {}) => {
    const ordersModel = {
      findOneAndUpdate: jest.fn().mockResolvedValue(opts.lockOk === false ? null : { _id: 'to1' }),
      updateOne: jest.fn().mockResolvedValue({}),
    };
    const lotsModel = { findOne: jest.fn().mockResolvedValue({ _id: 'loteX' }) };
    p.collections = {
      'transformation-orders': { Model: ordersModel },
      'inventory-lots': { Model: lotsModel },
    };
    return { ordersModel, lotsModel };
  };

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

  it('camino feliz replicando lotes del bulto a las unidades', async () => {
    setModels();
    p.create
      .mockResolvedValueOnce({ id: 'out1', lotDetails: [{ lot: 'l1', lotNumber: 'L1', quantity: 2 }] })
      .mockResolvedValue({ id: 'in1' });
    p.findByID.mockResolvedValue({ id: 'l1', expiryDate: '2026-10-01' });
    const res = makeRes();
    await h(
      { ...admin, body: { orderId: 'to1', transformations: [{ bulkId: 'b', unitId: 'u', qtyToTransform: 2, unitsPerBulto: 6 }] } },
      res
    );
    expect(p.create).toHaveBeenCalledTimes(2); // OUT + 1 IN por lote
    expect(p.create.mock.calls[1][0].data).toMatchObject({ type: 'in', lotNumber: 'L1', quantity: 12 });
    // marcó la orden como completada vía payload.update
    expect(p.update).toHaveBeenCalledWith(expect.objectContaining({ collection: 'transformation-orders', id: 'to1' }));
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });

  it('409 si la orden ya fue procesada o está en proceso (retry/doble click)', async () => {
    setModels({ lockOk: false });
    const res = makeRes();
    await h(
      { ...admin, body: { orderId: 'to1', transformations: [{ bulkId: 'b', unitId: 'u', qtyToTransform: 2, unitsPerBulto: 6 }] } },
      res
    );
    expect(res.status).toHaveBeenCalledWith(409);
    expect(p.create).not.toHaveBeenCalled(); // no movió inventario
  });

  it('fallo a mitad: compensa los movimientos aplicados y devuelve la orden a pending', async () => {
    const { ordersModel } = setModels();
    p.create
      .mockResolvedValueOnce({ id: 'out1', lotDetails: [{ lot: 'l1', lotNumber: 'L1', quantity: 2 }] }) // OUT ok
      .mockRejectedValueOnce(new Error('boom IN'))  // IN falla
      .mockResolvedValue({ id: 'comp' });           // compensaciones OK
    p.findByID.mockResolvedValue({ id: 'l1' });
    const res = makeRes();
    await h(
      { ...admin, body: { orderId: 'to1', transformations: [{ bulkId: 'b', unitId: 'u', qtyToTransform: 2, unitsPerBulto: 6 }] } },
      res
    );
    expect(res.status).toHaveBeenCalledWith(500);
    // Compensación del OUT: 'in' del bulto (restaura lotes vía referencia)
    const comp = p.create.mock.calls[2][0].data;
    expect(comp).toMatchObject({ product: 'b', type: 'in', concept: 'cancellation', quantity: 2 });
    // Orden liberada para reintento
    expect(ordersModel.updateOne).toHaveBeenCalledWith({ _id: 'to1' }, { $set: { status: 'pending' } });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ compensated: true, compensationFailures: 0 }));
  });

  it('fallo de la propia compensación se cuenta y no rompe la respuesta', async () => {
    setModels();
    p.create
      .mockResolvedValueOnce({ id: 'out1', lotDetails: [] }) // OUT ok
      .mockRejectedValue(new Error('todo falla'));           // IN y compensaciones fallan
    const res = makeRes();
    await h(
      { ...admin, body: { transformations: [{ bulkId: 'b', unitId: 'u', qtyToTransform: 2, unitsPerBulto: 6 }] } },
      res
    );
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ compensationFailures: 1 }));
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

describe('POST /order/:id/reset (recuperar orden atascada en processing)', () => {
  const h = getHandler(router, 'post', '/order/:id/reset');
  const withMov = (applied: any) => { p.collections = { 'inventory-movements': { Model: { findOne: jest.fn().mockResolvedValue(applied) } } }; };

  it('403 sin permisos', async () => {
    const res = makeRes();
    await h({ user: null, params: { id: 'o1' } }, res);
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('404 si la orden no existe', async () => {
    p.findByID.mockResolvedValue(null);
    const res = makeRes();
    await h({ ...admin, params: { id: 'oX' } }, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('400 si la orden no está en processing', async () => {
    p.findByID.mockResolvedValue({ id: 'o1', status: 'completed' });
    const res = makeRes();
    await h({ ...admin, params: { id: 'o1' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('409 si ya tiene movimientos aplicados (no es seguro reintentar)', async () => {
    p.findByID.mockResolvedValue({ id: 'o1', status: 'processing' });
    withMov({ _id: 'mv1' });
    const res = makeRes();
    await h({ ...admin, params: { id: 'o1' } }, res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(p.update).not.toHaveBeenCalled();
  });

  it('devuelve a pending si está en processing y sin movimientos', async () => {
    p.findByID.mockResolvedValue({ id: 'o1', status: 'processing' });
    withMov(null);
    const res = makeRes();
    await h({ ...admin, params: { id: 'o1' } }, res);
    expect(p.update).toHaveBeenCalledWith({ collection: 'transformation-orders', id: 'o1', data: { status: 'pending' } });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });
});
