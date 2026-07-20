import Payments from '../Payments';
import { makeMockPayload, makeReq, getHook } from '../../__tests__/helpers';

describe('Payments access', () => {
  const a = Payments.access as any;
  const SA = { collection: 'admins', role: { isSuperAdmin: true } };
  it('read/create requieren usuario; update/delete solo admins', async () => {
    expect(await a.read({ req: { user: SA } })).toBe(true);
    expect(await a.read({ req: { user: null } })).toBe(false);
    expect(await a.create({ req: { user: SA } })).toBe(true);
    expect(await a.update({ req: { user: SA } })).toBe(true);
    expect(await a.update({ req: { user: { collection: 'users' } } })).toBe(false);
    expect(await a.delete({ req: { user: SA } })).toBe(true);
    expect(await a.delete({ req: { user: { collection: 'users' } } })).toBe(false);
  });
});

describe('Payments afterChange — descuento de CxP', () => {
  const afterChange = getHook(Payments, 'afterChange');

  it('deja la CxP en partial cuando queda saldo', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ pendingBalance: 100 }) });
    await afterChange({ doc: { cxp: 'c1', totalAmountBase: 40 }, operation: 'create', req: makeReq(payload) });
    expect(payload.update).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'cxp', id: 'c1', data: { pendingBalance: 60, status: 'partial' } })
    );
  });

  it('liquida la CxP (paid) cuando el saldo llega a 0', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ pendingBalance: 40 }) });
    await afterChange({ doc: { cxp: { id: 'c1' }, totalAmountBase: 40 }, operation: 'create', req: makeReq(payload) });
    expect(payload.update.mock.calls[0][0].data).toEqual({ pendingBalance: 0, status: 'paid' });
  });

  it('no toca CxP en update', async () => {
    const payload = makeMockPayload();
    await afterChange({ doc: { cxp: 'c1', totalAmountBase: 40 }, operation: 'update', req: makeReq(payload) });
    expect(payload.update).not.toHaveBeenCalled();
  });

  it('no hace nada si no hay cxp', async () => {
    const payload = makeMockPayload();
    await afterChange({ doc: { totalAmountBase: 40 }, operation: 'create', req: makeReq(payload) });
    expect(payload.findByID).not.toHaveBeenCalled();
  });
});
