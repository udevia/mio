import Retentions from '../Retentions';
import { makeMockPayload, makeReq, getHook } from '../../__tests__/helpers';

describe('Retentions afterChange — descuenta CxP', () => {
  const afterChange = getHook(Retentions, 'afterChange');

  it('resta el monto retenido y deja partial', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ pendingBalance: 100 }) });
    await afterChange({ doc: { cxp: 'c1', amount: 15 }, operation: 'create', req: makeReq(payload) });
    expect(payload.update.mock.calls[0][0].data).toEqual({ pendingBalance: 85, status: 'partial' });
  });

  it('marca paid cuando cubre todo el saldo', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ pendingBalance: 15 }) });
    await afterChange({ doc: { cxp: { id: 'c1' }, amount: 20 }, operation: 'create', req: makeReq(payload) });
    expect(payload.update.mock.calls[0][0].data).toEqual({ pendingBalance: 0, status: 'paid' });
  });

  it('ignora update y docs sin cxp', async () => {
    const payload = makeMockPayload();
    await afterChange({ doc: { cxp: 'c1', amount: 15 }, operation: 'update', req: makeReq(payload) });
    await afterChange({ doc: { amount: 15 }, operation: 'create', req: makeReq(payload) });
    expect(payload.update).not.toHaveBeenCalled();
  });
});
