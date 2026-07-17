jest.mock('payload', () => ({
  __esModule: true,
  default: { find: jest.fn(), create: jest.fn() },
}));

import router from '../purchase-suggestion';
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
  p.find.mockReset().mockResolvedValue({ docs: [], hasNextPage: false });
  p.create.mockReset().mockResolvedValue({ id: 'po1' });
});

describe('GET /api/purchases/suggestion', () => {
  const h = getHandler(router, 'get', '/api/purchases/suggestion');

  it('200 con dataset vacío', async () => {
    const res = makeRes();
    await h({ query: {} }, res);
    const arg = res.json.mock.calls[0][0];
    expect(arg.success).toBe(true);
    expect(arg.suggestions).toEqual([]);
  });

  it('500 si find falla', async () => {
    p.find.mockRejectedValue(new Error('boom'));
    const res = makeRes();
    await h({ query: {} }, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});

describe('POST /api/purchases/bulk-po', () => {
  const h = getHandler(router, 'post', '/api/purchases/bulk-po');

  it('400 si faltan datos', async () => {
    const res = makeRes();
    await h({ body: { supplierId: 's1', items: [] } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('genera correlativo OC incremental', async () => {
    p.find.mockResolvedValue({ docs: [{ poNumber: 'OC-0004' }] });
    const res = makeRes();
    await h({ body: { supplierId: 's1', items: [{ id: 'p1', suggested: 3, cost: 2 }] } }, res);
    const createArg = p.create.mock.calls[0][0];
    expect(createArg.data.poNumber).toBe('OC-0005');
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });

  it('500 si create falla', async () => {
    p.create.mockRejectedValue(new Error('boom'));
    const res = makeRes();
    await h({ body: { supplierId: 's1', items: [{ id: 'p1', suggested: 1 }] } }, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});
