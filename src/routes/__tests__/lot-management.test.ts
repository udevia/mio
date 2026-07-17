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
  it('400 si saldo insuficiente', async () => {
    p.findByID.mockResolvedValue({ quantity: 2, product: 'p1', warehouse: 'W' });
    const res = makeRes();
    await getHandler(router, 'post', '/split-lot')(
      { body: { sourceLotId: 's1', quantity: 5 } },
      res
    );
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('camino feliz: descuenta origen y upsert destino', async () => {
    p.findByID.mockResolvedValue({ quantity: 10, product: 'p1', warehouse: 'W' });
    const findOneAndUpdate = jest.fn().mockResolvedValue({ id: 'dest' });
    p.collections = { 'inventory-lots': { Model: { findOneAndUpdate } } };
    const res = makeRes();
    await getHandler(router, 'post', '/split-lot')(
      { body: { sourceLotId: 's1', newLotNumber: 'N1', newExpiryDate: '2026-05-01', quantity: 4 } },
      res
    );
    expect(p.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 's1', data: { quantity: 6 } })
    );
    expect(findOneAndUpdate).toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, newLot: { id: 'dest' } })
    );
  });

  it('500 si algo falla', async () => {
    p.findByID.mockRejectedValue(new Error('x'));
    const res = makeRes();
    await getHandler(router, 'post', '/split-lot')({ body: { sourceLotId: 's1', quantity: 1 } }, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});
