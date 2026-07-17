jest.mock('payload', () => ({
  __esModule: true,
  default: { find: jest.fn(), findByID: jest.fn() },
}));

import router from '../coupons';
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
const validate = getHandler(router, 'post', '/validate');
const coupon = (over: any = {}) => ({ id: 'c1', code: 'SAVE', isActive: true, ...over });

beforeEach(() => {
  p.find.mockReset().mockResolvedValue({ docs: [] });
  p.findByID.mockReset().mockResolvedValue(null);
});

it('400 si falta el código', async () => {
  const res = makeRes();
  await validate({ body: {} }, res);
  expect(res.status).toHaveBeenCalledWith(400);
});

it('404 si el cupón no existe', async () => {
  p.find.mockResolvedValue({ docs: [] });
  const res = makeRes();
  await validate({ body: { code: 'x' } }, res);
  expect(res.status).toHaveBeenCalledWith(404);
});

it('400 si el cupón no está activo', async () => {
  p.find.mockResolvedValue({ docs: [coupon({ isActive: false })] });
  const res = makeRes();
  await validate({ body: { code: 'save' } }, res);
  expect(res.status).toHaveBeenCalledWith(400);
});

it('400 si el cupón expiró', async () => {
  p.find.mockResolvedValue({ docs: [coupon({ expiresAt: '2000-01-01' })] });
  const res = makeRes();
  await validate({ body: { code: 'save' } }, res);
  expect(res.status).toHaveBeenCalledWith(400);
});

it('400 si alcanzó el límite de usos', async () => {
  p.find.mockResolvedValue({ docs: [coupon({ maxUses: 2, usedCount: 2 })] });
  const res = makeRes();
  await validate({ body: { code: 'save' } }, res);
  expect(res.status).toHaveBeenCalledWith(400);
});

it('calcula descuento porcentual', async () => {
  p.find.mockResolvedValue({ docs: [coupon({ type: 'percentage', value: 10 })] });
  const res = makeRes();
  await validate({ body: { code: 'save', subtotal: 100 } }, res);
  expect(res.json).toHaveBeenCalledWith(
    expect.objectContaining({ valid: true, discountAmount: 10 })
  );
});

it('calcula descuento fijo (cap al subtotal)', async () => {
  p.find.mockResolvedValue({ docs: [coupon({ type: 'fixed', value: 500 })] });
  const res = makeRes();
  await validate({ body: { code: 'save', subtotal: 30 } }, res);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ discountAmount: 30 }));
});

it('400 progresivo sin nivel alcanzado', async () => {
  p.find.mockResolvedValue({
    docs: [coupon({ type: 'progressive', progressiveConfig: [{ minSubtotal: 100, discountPercentage: 5 }] })],
  });
  const res = makeRes();
  await validate({ body: { code: 'save', subtotal: 50 } }, res);
  expect(res.status).toHaveBeenCalledWith(400);
});

it('500 en error interno', async () => {
  p.find.mockRejectedValue(new Error('boom'));
  const res = makeRes();
  await validate({ body: { code: 'x' } }, res);
  expect(res.status).toHaveBeenCalledWith(500);
});
