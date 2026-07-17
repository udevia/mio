jest.mock('payload', () => ({
  __esModule: true,
  default: { find: jest.fn() },
}));

import router from '../cxp-reports';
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
});

describe('GET /statement-of-account/:supplierId', () => {
  const h = getHandler(router, 'get', '/statement-of-account/:supplierId');

  it('calcula el saldo acumulado (cargo - abono)', async () => {
    p.find
      .mockResolvedValueOnce({ docs: [{ id: 'c1', date: '2026-01-01', invoiceNumber: 'F1', totalAmount: 100 }] }) // compras
      .mockResolvedValueOnce({ docs: [{ id: 'pg1', date: '2026-01-02', totalAmountBase: 40 }] }) // pagos
      .mockResolvedValueOnce({ docs: [] }) // retenciones
      .mockResolvedValueOnce({ docs: [] }); // notas credito
    const res = makeRes();
    await h({ params: { supplierId: 's1' }, query: {} }, res);
    const arg = res.json.mock.calls[0][0];
    expect(arg.success).toBe(true);
    expect(arg.finalBalance).toBe(60);
    expect(arg.totalTransactions).toBe(2);
  });

  it('500 si falla', async () => {
    p.find.mockRejectedValue(new Error('boom'));
    const res = makeRes();
    await h({ params: { supplierId: 's1' }, query: {} }, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});

describe('GET /aging-analysis', () => {
  const h = getHandler(router, 'get', '/aging-analysis');

  it('401 sin usuario', async () => {
    const res = makeRes();
    await h({}, res);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('agrupa por proveedor y calcula aging', async () => {
    p.find.mockResolvedValue({
      docs: [
        {
          id: 'x1',
          dueDate: '2000-01-01',
          totalAmount: 100,
          pendingBalance: 100,
          supplier: { id: 's1', name: 'Prov 1', rif: 'J1' },
          purchase: { invoiceNumber: 'F1' },
        },
      ],
    });
    const res = makeRes();
    await h({ user: { id: 'a1' } }, res);
    const arg = res.json.mock.calls[0][0];
    expect(arg.success).toBe(true);
    expect(arg.summary).toHaveLength(1);
    expect(arg.details[0].agingStatus).toBe('overdue');
  });

  it('500 si falla', async () => {
    p.find.mockRejectedValue(new Error('boom'));
    const res = makeRes();
    await h({ user: { id: 'a1' } }, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});
