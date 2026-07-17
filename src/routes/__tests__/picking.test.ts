jest.mock('payload', () => ({
  __esModule: true,
  default: { find: jest.fn(), findByID: jest.fn(), update: jest.fn() },
}));

import router from '../picking';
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
  p.update.mockReset().mockResolvedValue({ id: 'o1', number: 'F-1' });
});

describe('GET /lista', () => {
  const h = getHandler(router, 'get', '/lista');

  it('devuelve solo órdenes con productos detal', async () => {
    p.find.mockResolvedValue({
      totalDocs: 2,
      docs: [
        {
          id: 'o1',
          number: 'F-1',
          invoice: { name: 'Cliente A' },
          products: [
            { product: { id: 'pd', title: 'Detal', detal: true, images: [{ image: { url: 'http://x/y.png' } }] }, quantity: 3 },
            { product: { id: 'pm', title: 'Mayor', detal: false }, quantity: 1 },
          ],
        },
        { id: 'o2', number: 'F-2', products: [{ product: { id: 'pm2', detal: false }, quantity: 1 }] },
      ],
    });
    const res = makeRes();
    await h({}, res);
    const payloadArg = res.json.mock.calls[0][0];
    expect(payloadArg.success).toBe(true);
    expect(payloadArg.orders).toHaveLength(1);
    expect(payloadArg.orders[0].products).toHaveLength(1);
    expect(payloadArg.orders[0].products[0].id).toBe('pd');
  });

  it('500 si falla', async () => {
    p.find.mockRejectedValue(new Error('boom'));
    const res = makeRes();
    await h({}, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});

describe('POST /mark-packed', () => {
  const h = getHandler(router, 'post', '/mark-packed');

  it('400 si falta orderId', async () => {
    const res = makeRes();
    await h({ body: {} }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('camino feliz: marca embalado', async () => {
    const res = makeRes();
    await h({ body: { orderId: 'o1' } }, res);
    expect(p.update).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'ordenes', id: 'o1' })
    );
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });

  it('500 si update falla', async () => {
    p.update.mockRejectedValue(new Error('x'));
    const res = makeRes();
    await h({ body: { orderId: 'o1' } }, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});
