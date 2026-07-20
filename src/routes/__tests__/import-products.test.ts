jest.mock('payload', () => ({
  __esModule: true,
  default: { find: jest.fn(), create: jest.fn(), update: jest.fn() },
}));

import router from '../import-products';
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
  p.find.mockReset().mockResolvedValue({ docs: [] });
  p.create.mockReset().mockResolvedValue({ id: 'x' });
});

describe('POST /products', () => {
  const h = getHandler(router, 'post', '/products');

  it('400 si el body no es objeto', async () => {
    const res = makeRes();
    await h({ body: null, headers: {} }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('401 si no hay header de autorización', async () => {
    const res = makeRes();
    await h({ body: { products: [] }, headers: {} }, res);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('401 si API Key no corresponde a un admin', async () => {
    p.find.mockResolvedValue({ docs: [] });
    const res = makeRes();
    await h({ body: { products: [] }, headers: { authorization: 'users API-Key nope' } }, res);
    expect(res.status).toHaveBeenCalledWith(401);
  });
});

describe('GET /products/verify-key', () => {
  const h = getHandler(router, 'get', '/products/verify-key');

  it('400 si falta apiKey', async () => {
    const res = makeRes();
    await h({ query: {} }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('valid:true si el admin existe', async () => {
    p.find.mockResolvedValue({ docs: [{ email: 'a@b.com', name: 'Adm', collection: 'admins', role: { isSuperAdmin: true } }] });
    const res = makeRes();
    await h({ query: { apiKey: 'KEY123' } }, res);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ valid: true, user: expect.objectContaining({ hasProductCreatePermission: true }) })
    );
  });

  it('valid:false si no se halla la key', async () => {
    p.find.mockResolvedValue({ docs: [] });
    const res = makeRes();
    await h({ query: { apiKey: 'KEY123' } }, res);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ valid: false }));
  });
});

describe('GET /products/example', () => {
  it('devuelve un ejemplo con array products', async () => {
    const res = makeRes();
    getHandler(router, 'get', '/products/example')({}, res);
    const arg = res.json.mock.calls[0][0];
    expect(Array.isArray(arg.products)).toBe(true);
    expect(arg.products.length).toBeGreaterThan(0);
  });
});
