jest.mock('payload', () => ({
  __esModule: true,
  default: { find: jest.fn(), findByID: jest.fn() },
}));

import router from '../reports';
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
  res.setHeader = jest.fn();
  return res;
}
const p = payload as any;
const admin = { user: { id: 'a1', collection: 'admins' } };

beforeEach(() => {
  p.find.mockReset().mockResolvedValue({ docs: [], totalDocs: 0 });
  p.findByID.mockReset().mockResolvedValue(null);
});

// Endpoints protegidos: sin usuario admin/supervisor deben devolver 403
describe.each([
  ['/dashboard'],
  ['/kardex'],
  ['/price-list'],
  ['/inventory-valuation'],
  ['/sales-by-client'],
  ['/sales-by-product'],
  ['/purchases-summary'],
])('control de acceso %s', (path) => {
  it('403 si no es admin/supervisor', async () => {
    const res = makeRes();
    await getHandler(router, 'get', path)({ user: { collection: 'users' }, query: {} }, res);
    expect(res.status).toHaveBeenCalledWith(403);
  });
});

describe('GET /dashboard camino feliz vacío', () => {
  it('responde JSON sin órdenes', async () => {
    p.find.mockResolvedValue({ docs: [] });
    const res = makeRes();
    await getHandler(router, 'get', '/dashboard')({ ...admin, query: {} }, res);
    expect(res.json).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalledWith(403);
  });
});

describe('GET /kardex camino feliz vacío', () => {
  it('responde con dataset vacío', async () => {
    p.find.mockResolvedValue({ docs: [] });
    const res = makeRes();
    await getHandler(router, 'get', '/kardex')({ ...admin, query: {} }, res);
    expect(res.json).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalledWith(403);
  });
});
