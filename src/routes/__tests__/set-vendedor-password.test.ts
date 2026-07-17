jest.mock('payload', () => ({
  __esModule: true,
  default: { find: jest.fn(), update: jest.fn() },
}));

import router from '../set-vendedor-password';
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
const handler = getHandler(router, 'post', '/set-vendedor-password');
const admin = { user: { id: 'a1', collection: 'admins' } };

beforeEach(() => {
  p.find.mockReset().mockResolvedValue({ docs: [] });
  p.update.mockReset().mockResolvedValue({ id: 'v1' });
});

it('401 si no es admin', async () => {
  const res = makeRes();
  await handler({ user: { collection: 'users' }, body: {} }, res);
  expect(res.status).toHaveBeenCalledWith(401);
});

it('400 si falta email', async () => {
  const res = makeRes();
  await handler({ ...admin, body: { password: 'secret1' } }, res);
  expect(res.status).toHaveBeenCalledWith(400);
});

it('400 si password inválido (<6)', async () => {
  const res = makeRes();
  await handler({ ...admin, body: { email: 'a@b.com', password: '123' } }, res);
  expect(res.status).toHaveBeenCalledWith(400);
});

it('404 si vendedor no existe', async () => {
  p.find.mockResolvedValue({ docs: [] });
  const res = makeRes();
  await handler({ ...admin, body: { email: 'a@b.com', password: 'secret1' } }, res);
  expect(res.status).toHaveBeenCalledWith(404);
});

it('camino feliz: actualiza contraseña', async () => {
  p.find.mockResolvedValue({ docs: [{ id: 'v1', email: 'a@b.com', name: 'Ana' }] });
  const res = makeRes();
  await handler({ ...admin, body: { email: 'a@b.com', password: 'secret1' } }, res);
  expect(p.update).toHaveBeenCalledWith(
    expect.objectContaining({ collection: 'vendedores', id: 'v1' })
  );
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
});

it('500 si payload.update falla', async () => {
  p.find.mockResolvedValue({ docs: [{ id: 'v1', email: 'a@b.com' }] });
  p.update.mockRejectedValue(new Error('boom'));
  const res = makeRes();
  await handler({ ...admin, body: { email: 'a@b.com', password: 'secret1' } }, res);
  expect(res.status).toHaveBeenCalledWith(500);
});
