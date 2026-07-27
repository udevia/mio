jest.mock('payload', () => ({
  __esModule: true,
  default: { find: jest.fn(), findByID: jest.fn(), create: jest.fn(), update: jest.fn(), collections: {} },
}));

import router from '../inventory-fix';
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

beforeEach(() => {
  p.find.mockReset().mockResolvedValue({ docs: [], totalDocs: 0 });
  p.findByID.mockReset().mockResolvedValue(null);
  p.create.mockReset().mockResolvedValue({ id: 'mov' });
  p.update.mockReset().mockResolvedValue({ id: 'upd' });
  p.collections = {
    'inventory-movements': { Model: { updateOne: jest.fn().mockResolvedValue({}) } },
    'inventory-lots': { Model: { aggregate: jest.fn().mockResolvedValue([]) } },
  };
});

describe('GET /product/:id', () => {
  const h = getHandler(router, 'get', '/product/:id');
  it('devuelve movimientos', async () => {
    p.find.mockResolvedValue({ docs: [{ id: 'm1' }], totalDocs: 1 });
    const res = makeRes();
    await h({ params: { id: 'p1' } }, res);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ productId: 'p1', totalMovements: 1 })
    );
  });
  it('500 si falla', async () => {
    p.find.mockRejectedValue(new Error('boom'));
    const res = makeRes();
    await h({ params: { id: 'p1' } }, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});

describe('GET /scan (vía reconcileAll batch)', () => {
  const h = getHandler(router, 'get', '/scan');
  // /scan usa los Models crudos (productos.find().limit().lean() + aggregations)
  const setScanModels = (products: any[], kardex: any[], lots: any[]) => {
    p.collections = {
      productos: { Model: { find: () => ({ limit: () => ({ lean: async () => products }) }) } },
      'inventory-movements': { Model: { aggregate: jest.fn().mockResolvedValue(kardex) } },
      'inventory-lots': { Model: { aggregate: jest.fn().mockResolvedValue(lots) } },
    };
  };
  const g = (pid: string, w: string, qty: number) => ({ _id: { p: pid, w }, qty });

  it('detecta descuadre entre maestro y kardex', async () => {
    setScanModels(
      [{ _id: 'p1', title: 'A', sku: 'S', stockMain: 99, quantity: 99 }],
      [g('p1', 'MAIN', 5)],
      [g('p1', 'MAIN', 99)],
    );
    const res = makeRes();
    await h({}, res);
    const arg = res.json.mock.calls[0][0];
    expect(arg.count).toBe(1);
    expect(arg.inconsistencies[0].type).toBe('WAREHOUSE_MISMATCH');
  });

  it('detecta LOT_MISMATCH cuando bucket==kardex pero los lotes no cuadran', async () => {
    setScanModels(
      [{ _id: 'p1', title: 'A', sku: 'S', stockMain: 10, quantity: 10 }],
      [g('p1', 'MAIN', 10)],
      [g('p1', 'MAIN', -3)],
    );
    const res = makeRes();
    await h({}, res);
    const arg = res.json.mock.calls[0][0];
    expect(arg.count).toBe(1);
    expect(arg.inconsistencies[0].type).toBe('LOT_MISMATCH');
    expect(arg.inconsistencies[0].hasNegativeLot).toBe(true);
  });

  it('500 si el escaneo falla', async () => {
    p.collections = { productos: { Model: { find: () => { throw new Error('boom'); } } } };
    const res = makeRes();
    await h({}, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});

describe('POST /bulk-fix', () => {
  const h = getHandler(router, 'post', '/bulk-fix');
  it('400 si faltan productIds', async () => {
    const res = makeRes();
    await h({ body: {} }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });
  it('recalcula y actualiza stock', async () => {
    p.find.mockResolvedValue({ docs: [{ type: 'in', quantity: 10, warehouse: 'MAIN' }] });
    const res = makeRes();
    await h({ body: { productIds: ['p1'] } }, res);
    expect(p.update).toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, fixedCount: 1 }));
  });
});

describe('POST /recalculate', () => {
  const h = getHandler(router, 'post', '/recalculate');
  it('400 si falta productId', async () => {
    const res = makeRes();
    await h({ body: {} }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });
  it('400 si no hay historial', async () => {
    p.find.mockResolvedValue({ docs: [] });
    const res = makeRes();
    await h({ body: { productId: 'p1' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });
  it('recalcula secuencia y stock', async () => {
    p.find.mockResolvedValue({ docs: [{ id: 'm1', type: 'in', quantity: 4, warehouse: 'MAIN' }] });
    const res = makeRes();
    await h({ body: { productId: 'p1', initialMain: 0 } }, res);
    expect(p.collections['inventory-movements'].Model.updateOne).toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, finalStock: 4 }));
  });
});

describe('POST /initialize', () => {
  const h = getHandler(router, 'post', '/initialize');
  it('400 si falta productId', async () => {
    const res = makeRes();
    await h({ body: {} }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });
  it('404 si el producto no existe', async () => {
    p.findByID.mockResolvedValue(null);
    const res = makeRes();
    await h({ body: { productId: 'p1' } }, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });
  it('crea movimiento de saldo inicial', async () => {
    p.findByID.mockResolvedValue({ id: 'p1', stockMain: 12, quantity: 12 });
    const res = makeRes();
    await h({ body: { productId: 'p1', warehouse: 'MAIN' } }, res);
    expect(p.create).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'inventory-movements' })
    );
    expect(res.json).toHaveBeenCalledWith({ success: true, initialStock: 12 });
  });
});

describe('GET /rebuild-kardex', () => {
  const h = getHandler(router, 'get', '/rebuild-kardex');
  it('reconstruye todos los productos', async () => {
    p.find
      .mockResolvedValueOnce({ docs: [{ id: 'p1' }] }) // productos
      .mockResolvedValueOnce({ docs: [{ id: 'm1', type: 'in', quantity: 3, warehouse: 'MAIN' }] }); // movimientos
    const res = makeRes();
    await h({}, res);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, summary: expect.objectContaining({ fixed: 1 }) })
    );
  });
});

describe('inventory-fix — middleware de acceso', () => {
  const middleware = (router as any).stack.find((l: any) => !l.route).handle;

  it('403 sin usuario; next() con usuario', () => {
    const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    const next = jest.fn();
    middleware({ user: null }, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();

    const next2 = jest.fn();
    middleware({ user: { id: 'u1', collection: 'supervisores' } }, { status: jest.fn().mockReturnThis(), json: jest.fn() }, next2);
    expect(next2).toHaveBeenCalled();
  });
});
