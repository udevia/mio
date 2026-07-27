jest.mock('payload', () => ({
  __esModule: true,
  default: {
    find: jest.fn(),
    findByID: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    collections: {},
  },
}));

import router from '../lot-management';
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
  res.send = jest.fn().mockReturnValue(res);
  return res;
}

const p = payload as any;

beforeEach(() => {
  p.find.mockReset().mockResolvedValue({ docs: [], totalDocs: 0 });
  p.findByID.mockReset().mockResolvedValue(null);
  p.create.mockReset().mockResolvedValue({ id: 'new' });
  p.update.mockReset().mockResolvedValue({ id: 'upd' });
  p.collections = {};
});

describe('lot-management GET /product/:id', () => {
  it('devuelve los lotes del producto', async () => {
    p.find.mockResolvedValue({ docs: [{ id: 'l1' }, { id: 'l2' }] });
    const res = makeRes();
    await getHandler(router, 'get', '/product/:id')({ params: { id: 'p1' } }, res);
    expect(res.json).toHaveBeenCalledWith({ lots: [{ id: 'l1' }, { id: 'l2' }] });
  });

  it('500 si falla la búsqueda', async () => {
    p.find.mockRejectedValue(new Error('boom'));
    const res = makeRes();
    await getHandler(router, 'get', '/product/:id')({ params: { id: 'p1' } }, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});

describe('lot-management POST /update-lot', () => {
  it('actualiza el lote con expiryDate ISO', async () => {
    const res = makeRes();
    await getHandler(router, 'post', '/update-lot')(
      { body: { lotId: 'l1', lotNumber: 'A1', expiryDate: '2026-01-01' } },
      res
    );
    expect(p.update).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'inventory-lots', id: 'l1' })
    );
    expect(res.json).toHaveBeenCalledWith({ success: true, lot: { id: 'upd' } });
  });

  it('maneja expiryDate ausente (null)', async () => {
    const res = makeRes();
    await getHandler(router, 'post', '/update-lot')(
      { body: { lotId: 'l1', lotNumber: 'A1' } },
      res
    );
    const arg = p.update.mock.calls[0][0];
    expect(arg.data.expiryDate).toBeNull();
  });

  it('500 si update falla', async () => {
    p.update.mockRejectedValue(new Error('x'));
    const res = makeRes();
    await getHandler(router, 'post', '/update-lot')({ body: { lotId: 'l1' } }, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});

describe('lot-management POST /split-lot', () => {
  it('400 si cantidad inválida o lote origen inexistente', async () => {
    const res = makeRes();
    await getHandler(router, 'post', '/split-lot')({ body: { sourceLotId: 's1', quantity: 0 } }, res);
    expect(res.status).toHaveBeenCalledWith(400);

    p.findByID.mockResolvedValue(null);
    p.collections = { 'inventory-lots': { Model: { findOneAndUpdate: jest.fn() } } };
    const res2 = makeRes();
    await getHandler(router, 'post', '/split-lot')({ body: { sourceLotId: 's1', quantity: 2 } }, res2);
    expect(res2.status).toHaveBeenCalledWith(400);
  });

  it('400 si saldo insuficiente (guard atómico rechaza el decremento)', async () => {
    p.findByID.mockResolvedValue({ quantity: 2, product: 'p1', warehouse: 'W' });
    const findOneAndUpdate = jest.fn().mockResolvedValue(null); // guard $gte no matchea
    p.collections = { 'inventory-lots': { Model: { findOneAndUpdate } } };
    const res = makeRes();
    await getHandler(router, 'post', '/split-lot')(
      { body: { sourceLotId: 's1', quantity: 5 } },
      res
    );
    expect(findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 's1', quantity: { $gte: 5 } },
      { $inc: { quantity: -5 } }
    );
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('camino feliz: decremento condicional atómico en origen y upsert destino', async () => {
    p.findByID.mockResolvedValue({ quantity: 10, product: 'p1', warehouse: 'W' });
    const findOneAndUpdate = jest.fn()
      .mockResolvedValueOnce({ _id: 's1', quantity: 10 }) // decremento origen OK
      .mockResolvedValueOnce({ id: 'dest', quantity: 4 }); // upsert destino
    p.collections = { 'inventory-lots': { Model: { findOneAndUpdate } } };
    const res = makeRes();
    await getHandler(router, 'post', '/split-lot')(
      { body: { sourceLotId: 's1', newLotNumber: 'N1', newExpiryDate: '2026-05-01', quantity: 4 } },
      res
    );
    // El bug original: payload.update con valor absoluto (lost update entre splits concurrentes)
    expect(p.update).not.toHaveBeenCalled();
    expect(findOneAndUpdate).toHaveBeenNthCalledWith(1,
      { _id: 's1', quantity: { $gte: 4 } },
      { $inc: { quantity: -4 } }
    );
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, newLot: expect.objectContaining({ id: 'dest' }) })
    );
  });

  it('500 si algo falla', async () => {
    p.findByID.mockRejectedValue(new Error('x'));
    const res = makeRes();
    await getHandler(router, 'post', '/split-lot')({ body: { sourceLotId: 's1', quantity: 1 } }, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});

describe('lot-management — middleware de acceso', () => {
  const middleware = (router as any).stack.find((l: any) => !l.route).handle;

  it('403 sin usuario; next() con usuario', () => {
    const res = makeRes();
    const next = jest.fn();
    middleware({ user: null }, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();

    const next2 = jest.fn();
    middleware({ user: { id: 'u1', collection: 'admins' } }, makeRes(), next2);
    expect(next2).toHaveBeenCalled();
  });
});
