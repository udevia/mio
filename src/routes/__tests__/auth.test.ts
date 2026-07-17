jest.mock('payload', () => ({
  __esModule: true,
  default: { find: jest.fn(), login: jest.fn() },
}));

import router from '../auth';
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
  p.login.mockReset().mockResolvedValue({});
});

describe('POST /login', () => {
  const login = getHandler(router, 'post', '/login');

  it('400 si faltan credenciales', async () => {
    const res = makeRes();
    await login({ body: {} }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('401 si cédula no existe en ninguna colección', async () => {
    p.find.mockResolvedValue({ docs: [] });
    const res = makeRes();
    await login({ body: { email: '12345678', password: 'x' } }, res);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('200 login como usuario (email)', async () => {
    p.login.mockResolvedValueOnce({ token: 'T', user: { id: 'u1', email: 'a@b.com', name: 'Ana' } });
    const res = makeRes();
    await login({ body: { email: 'a@b.com', password: 'x' } }, res);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        token: 'T',
        user: expect.objectContaining({ collection: 'users', isVendedor: false }),
      })
    );
  });

  it('200 login como vendedor cuando usuario falla', async () => {
    p.login
      .mockRejectedValueOnce(new Error('no user'))
      .mockResolvedValueOnce({ token: 'TV', user: { id: 'v1', email: 'v@b.com', name: 'Ven' } });
    const res = makeRes();
    await login({ body: { email: 'v@b.com', password: 'x' } }, res);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'TV', user: expect.objectContaining({ isVendedor: true }) })
    );
  });

  it('401 si todos los logins fallan', async () => {
    p.login.mockRejectedValue(new Error('fail'));
    const res = makeRes();
    await login({ body: { email: 'a@b.com', password: 'x' } }, res);
    expect(res.status).toHaveBeenCalledWith(401);
  });
});

describe('GET /me', () => {
  const me = getHandler(router, 'get', '/me');

  it('401 si no hay token', async () => {
    const res = makeRes();
    await me({ headers: {}, cookies: {} }, res);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('200 con usuario en sesión', async () => {
    const res = makeRes();
    await me(
      { headers: { authorization: 'JWT abc' }, user: { id: 'u1', collection: 'vendedores', email: 'v@b.com' } },
      res
    );
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ user: expect.objectContaining({ isVendedor: true }) })
    );
  });

  it('401 si hay token pero no user', async () => {
    const res = makeRes();
    await me({ headers: { authorization: 'JWT abc' } }, res);
    expect(res.status).toHaveBeenCalledWith(401);
  });
});

describe('GET /buscar-cliente/:dni', () => {
  const h = getHandler(router, 'get', '/buscar-cliente/:dni');
  const vend = { user: { id: 'v1', collection: 'vendedores' } };

  it('401 sin usuario', async () => {
    const res = makeRes();
    await h({ params: { dni: '1' } }, res);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('403 si no es vendedor/admin', async () => {
    const res = makeRes();
    await h({ user: { collection: 'users' }, params: { dni: '123' } }, res);
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('400 si dni no es numérico', async () => {
    const res = makeRes();
    await h({ ...vend, params: { dni: 'abc' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('404 si cliente no existe', async () => {
    p.find.mockResolvedValue({ docs: [] });
    const res = makeRes();
    await h({ ...vend, params: { dni: '123' } }, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('200 con cliente, direcciones y facturación', async () => {
    p.find
      .mockResolvedValueOnce({ docs: [{ id: 'c1', email: 'c@b.com', name: 'Cli', dni: '123' }] })
      .mockResolvedValueOnce({ docs: [{ id: 'addr1' }] })
      .mockResolvedValueOnce({ docs: [{ id: 'inv1' }] });
    const res = makeRes();
    await h({ ...vend, params: { dni: '123' } }, res);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ found: true, direcciones: [{ id: 'addr1' }] })
    );
  });
});

describe('GET /buscar-clientes', () => {
  const h = getHandler(router, 'get', '/buscar-clientes');
  const admin = { user: { id: 'a1', collection: 'admins' } };

  it('403 si no autorizado', async () => {
    const res = makeRes();
    await h({ user: { collection: 'users' }, query: {} }, res);
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('400 si query muy corto', async () => {
    const res = makeRes();
    await h({ ...admin, query: { q: 'a' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('200 devuelve clientes mapeados', async () => {
    p.find.mockResolvedValue({
      totalDocs: 1,
      docs: [{ id: 'c1', email: 'c@b.com', name: 'Cli', dni: '9', phone: '5' }],
    });
    const res = makeRes();
    await h({ ...admin, query: { q: 'cli' } }, res);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ total: 1, clientes: [expect.objectContaining({ id: 'c1' })] })
    );
  });
});
