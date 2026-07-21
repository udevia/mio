import CxCPayments from '../CxCPayments';
import { makeMockPayload, makeReq, getHook } from '../../__tests__/helpers';

const hook = getHook(CxCPayments, 'afterChange');

// findByID router: primero 'cxc', luego 'ordenes'
function setup(cxcDoc: any, orderDoc: any = { id: 'o1' }) {
  const payload = makeMockPayload();
  payload.findByID = jest.fn(async ({ collection }: any) =>
    collection === 'cxc' ? cxcDoc : orderDoc
  );
  const req = makeReq(payload);
  return { payload, req };
}

beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

describe('CxCPayments access', () => {
  const a = async (fn: any, user: any) => fn({ req: { user } });
  it('read: requiere usuario; admin por ventas, no-admin true', async () => {
    expect(await a(CxCPayments.access!.read!, undefined)).toBe(false);
    expect(await a(CxCPayments.access!.read!, { collection: 'supervisores' })).toBe(true);
    expect(await a(CxCPayments.access!.read!, { collection: 'admins', role: { isSuperAdmin: true } })).toBe(true);
  });
  it('write solo admins', async () => {
    for (const fn of [CxCPayments.access!.create!, CxCPayments.access!.update!, CxCPayments.access!.delete!]) {
      expect(await a(fn, undefined)).toBe(false);
      expect(await a(fn, { collection: 'vendedores' })).toBe(false);
      expect(await a(fn, { collection: 'admins', role: { isSuperAdmin: true } })).toBe(true);
    }
  });
});

describe('CxCPayments afterChange', () => {
  it('no hace nada en update', async () => {
    const { payload, req } = setup({});
    await hook({ doc: { cxc: 'c1' }, operation: 'update', req } as any);
    expect(payload.findByID).not.toHaveBeenCalled();
  });

  it('abono USD que salda la deuda => status paid + inyecta pago bank en orden', async () => {
    const cxcDoc = { id: 'c1', order: 'o1', pendingBalanceUsd: 100, pendingBalance: 3600, status: 'open' };
    const { payload, req } = setup(cxcDoc);
    await hook({
      doc: { cxc: 'c1', amount: 100, currency: 'USD', exchangeRate: 36, type: 'bank', reference: 'REF1', bank: 'BOD' },
      operation: 'create', req,
    } as any);

    const cxcUpdate = payload.update.mock.calls.find((c: any[]) => c[0].collection === 'cxc');
    expect(cxcUpdate[0].data).toMatchObject({ pendingBalanceUsd: 0, status: 'paid' });
    const orderUpdate = payload.update.mock.calls.find((c: any[]) => c[0].collection === 'ordenes');
    expect(orderUpdate[0].data.bankInfo[0]).toMatchObject({ transaction: 'REF1', amount: 100 });
  });

  it('abono VES parcial => status partial + pago cash en orden', async () => {
    const cxcDoc = { id: 'c1', order: 'o1', pendingBalanceUsd: 100, pendingBalance: 3600, status: 'open' };
    const { payload, req } = setup(cxcDoc);
    await hook({
      doc: { cxc: { id: 'c1' }, amount: 360, currency: 'VES', exchangeRate: 36, type: 'cash' },
      operation: 'create', req,
    } as any);

    const cxcUpdate = payload.update.mock.calls.find((c: any[]) => c[0].collection === 'cxc');
    expect(cxcUpdate[0].data.status).toBe('partial');
    expect(cxcUpdate[0].data.pendingBalanceUsd).toBe(90); // 100 - 360/36
    const orderUpdate = payload.update.mock.calls.find((c: any[]) => c[0].collection === 'ordenes');
    expect(orderUpdate[0].data.paymentCash[0]).toMatchObject({ amount: 360, currency: 'VES' });
  });

  it('CxC vieja sin pendingBalanceUsd => calcula desde order.exchangeRate', async () => {
    const cxcDoc = { id: 'c1', order: { id: 'o1', exchangeRate: '36,5' }, pendingBalance: 3650, status: 'open' };
    const { payload, req } = setup(cxcDoc);
    await hook({
      doc: { cxc: 'c1', amount: 3650, currency: 'VES', exchangeRate: 36.5, type: 'bank' },
      operation: 'create', req,
    } as any);
    const cxcUpdate = payload.update.mock.calls.find((c: any[]) => c[0].collection === 'cxc');
    expect(cxcUpdate[0].data.status).toBe('paid');
  });

  it('captura errores sin propagar', async () => {
    const payload = makeMockPayload();
    payload.findByID = jest.fn().mockRejectedValue(new Error('boom'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const req = makeReq(payload);
    await expect(hook({ doc: { cxc: 'c1' }, operation: 'create', req } as any)).resolves.toBeUndefined();
  });
});
