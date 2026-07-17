import CreditNotes from '../CreditNotes';
import { makeMockPayload, makeReq, getHook } from '../../__tests__/helpers';

describe('CreditNotes afterChange — aplica a CxP', () => {
  const afterChange = getHook(CreditNotes, 'afterChange');

  it('resta el monto y deja partial', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ pendingBalance: 100 }) });
    await afterChange({ doc: { cxp: 'c1', amount: 30 }, operation: 'create', req: makeReq(payload) });
    expect(payload.update.mock.calls[0][0].data).toEqual({ pendingBalance: 70, status: 'partial' });
  });

  it('marca paid cuando salda la deuda', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ pendingBalance: 30 }) });
    await afterChange({ doc: { cxp: { id: 'c1' }, amount: 30 }, operation: 'create', req: makeReq(payload) });
    expect(payload.update.mock.calls[0][0].data).toEqual({ pendingBalance: 0, status: 'paid' });
  });

  it('no aplica si es update o no hay cxp', async () => {
    const payload = makeMockPayload();
    await afterChange({ doc: { cxp: 'c1', amount: 30 }, operation: 'update', req: makeReq(payload) });
    await afterChange({ doc: { amount: 30 }, operation: 'create', req: makeReq(payload) });
    expect(payload.update).not.toHaveBeenCalled();
  });
});
