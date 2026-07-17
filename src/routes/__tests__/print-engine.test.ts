jest.mock('payload', () => ({
  __esModule: true,
  default: { find: jest.fn(), findByID: jest.fn() },
}));

import router from '../print-engine';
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
  p.find.mockReset().mockResolvedValue({ docs: [] });
  p.findByID.mockReset().mockResolvedValue(null);
});

describe('GET /adjustment/:id', () => {
  const h = getHandler(router, 'get', '/adjustment/:id');

  it('404 si el ajuste no existe', async () => {
    p.findByID.mockResolvedValue(null);
    const res = makeRes();
    await h({ params: { id: 'x' } }, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('500 si findByID falla', async () => {
    p.findByID.mockRejectedValue(new Error('boom'));
    const res = makeRes();
    await h({ params: { id: 'x' } }, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});

describe('GET /:templateName/:id', () => {
  const h = getHandler(router, 'get', '/:templateName/:id');

  it('400 si templateName no está en el mapa', async () => {
    const res = makeRes();
    await h({ params: { templateName: 'inexistente', id: '1' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('404 si el documento no existe', async () => {
    p.find.mockResolvedValue({ docs: [] });
    p.findByID.mockResolvedValue(null);
    const res = makeRes();
    await h({ params: { templateName: 'invoice', id: '1' } }, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('404 si findByID lanza (colección/ID inválido)', async () => {
    p.find.mockResolvedValue({ docs: [] });
    p.findByID.mockRejectedValue(new Error('bad id'));
    const res = makeRes();
    await h({ params: { templateName: 'invoice', id: 'bad' } }, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });
});
