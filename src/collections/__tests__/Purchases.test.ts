import Purchases from '../Purchases';
import { makeMockPayload, makeReq, getHook } from '../../__tests__/helpers';

describe('Purchases beforeChange — validación al completar', () => {
  const beforeChange = getHook(Purchases, 'beforeChange');

  const runComplete = (items: any[], extra: Record<string, any> = {}) => {
    const payload = makeMockPayload();
    const req = makeReq(payload);
    return beforeChange({
      data: { status: 'completed', items, ...extra },
      originalDoc: { status: 'draft' },
      operation: 'update',
      req,
    });
  };

  it('rechaza costo unitario 0 al completar', async () => {
    await expect(
      runComplete([{ product: 'p1', quantity: 1, unitCost: 0 }])
    ).rejects.toThrow('El costo unitario debe ser mayor a 0 en todos los ítems.');
  });

  it('rechaza cantidad 0 al completar', async () => {
    await expect(
      runComplete([{ product: 'p1', quantity: 0, unitCost: 5 }])
    ).rejects.toThrow('La cantidad comprada debe ser mayor a 0 en todos los ítems.');
  });

  it('no valida cantidad/costo si sigue en borrador', async () => {
    const payload = makeMockPayload();
    const req = makeReq(payload);
    // draft -> draft: no dispara el guard de completar
    await expect(
      beforeChange({
        data: { status: 'draft', items: [{ product: 'p1', quantity: 0, unitCost: 0 }] },
        originalDoc: { status: 'draft' },
        operation: 'update',
        req,
      })
    ).resolves.toBeDefined();
  });
});
