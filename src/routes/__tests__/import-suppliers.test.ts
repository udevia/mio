jest.mock('payload', () => ({
  __esModule: true,
  default: { find: jest.fn(), create: jest.fn(), update: jest.fn() },
}));

import router from '../import-suppliers';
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
const h = getHandler(router, 'post', '/suppliers');

beforeEach(() => {
  p.find.mockReset().mockResolvedValue({ docs: [] });
  p.create.mockReset().mockResolvedValue({ id: 'nuevo' });
  p.update.mockReset().mockResolvedValue({ id: 'upd' });
});

it('400 si el body no es array', async () => {
  const res = makeRes();
  await h({ body: { suppliers: 'no-array' } }, res);
  expect(res.status).toHaveBeenCalledWith(400);
});

it('crea proveedor nuevo (limpia RIF e infiere docType)', async () => {
  p.find.mockResolvedValue({ docs: [] });
  const res = makeRes();
  await h({ body: [{ nombre: 'Prov', rif: 'J-12345-6' }] }, res);
  expect(p.create).toHaveBeenCalledWith(
    expect.objectContaining({
      collection: 'proveedores',
      data: expect.objectContaining({ docNumber: 'J123456', docType: 'J' }),
    })
  );
  const result = res.json.mock.calls[0][0];
  expect(result.created).toBe(1);
  expect(result.success).toBe(1);
});

it('cuenta error si faltan campos requeridos', async () => {
  const res = makeRes();
  await h({ body: [{ nombre: 'Sin RIF' }] }, res);
  const result = res.json.mock.calls[0][0];
  expect(result.errors).toBe(1);
  expect(p.create).not.toHaveBeenCalled();
});

it('proveedor existente sin updateExisting => error', async () => {
  p.find.mockResolvedValue({ docs: [{ id: 'e1' }] });
  const res = makeRes();
  await h({ body: { suppliers: [{ nombre: 'Prov', rif: 'J123' }] } }, res);
  const result = res.json.mock.calls[0][0];
  expect(result.errors).toBe(1);
  expect(p.update).not.toHaveBeenCalled();
});

it('proveedor existente con updateExisting => actualiza', async () => {
  p.find.mockResolvedValue({ docs: [{ id: 'e1' }] });
  const res = makeRes();
  await h({ body: { suppliers: [{ nombre: 'Prov', rif: 'J123' }], updateExisting: true } }, res);
  const result = res.json.mock.calls[0][0];
  expect(result.updated).toBe(1);
  expect(p.update).toHaveBeenCalled();
});
