jest.mock('payload', () => ({
  __esModule: true,
  default: { findByID: jest.fn() },
}));

import router from '../report-engine-v2';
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
const h = getHandler(router, 'get', '/preview/:templateId/:docId');

beforeEach(() => {
  p.findByID.mockReset().mockResolvedValue(null);
});

it('404 si la plantilla no existe', async () => {
  p.findByID.mockResolvedValueOnce(null);
  const res = makeRes();
  await h({ params: { templateId: 't1', docId: 'd1' } }, res);
  expect(res.status).toHaveBeenCalledWith(404);
  expect(res.send).toHaveBeenCalledWith('Plantilla no encontrada');
});

it('404 si el documento no existe', async () => {
  p.findByID
    .mockResolvedValueOnce({ name: 'T', dataSource: 'ordenes', htmlContent: '<p>x</p>' })
    .mockResolvedValueOnce(null);
  const res = makeRes();
  await h({ params: { templateId: 't1', docId: 'd1' } }, res);
  expect(res.status).toHaveBeenCalledWith(404);
  expect(res.send).toHaveBeenCalledWith('Documento de prueba no encontrado');
});

it('renderiza HTML con Handlebars', async () => {
  p.findByID
    .mockResolvedValueOnce({ name: 'T', dataSource: 'ordenes', htmlContent: 'Nro {{doc.number}}', cssContent: '.a{}' })
    .mockResolvedValueOnce({ id: 'd1', number: 'F-99' });
  const res = makeRes();
  await h({ params: { templateId: 't1', docId: 'd1' } }, res);
  const html = res.send.mock.calls[0][0];
  expect(html).toContain('Nro F-99');
  expect(html).toContain('window.print()');
});

it('500 si findByID falla', async () => {
  p.findByID.mockRejectedValue(new Error('boom'));
  const res = makeRes();
  await h({ params: { templateId: 't1', docId: 'd1' } }, res);
  expect(res.status).toHaveBeenCalledWith(500);
});
