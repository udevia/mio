import Purchases, { buildProductUpdate } from '../Purchases';
import { makeMockPayload, makeReq, getHook } from '../../__tests__/helpers';

describe('buildProductUpdate — normaliza supplier para no romper $addToSet', () => {
  it('sin addToSet devuelve $set clásico', () => {
    expect(buildProductUpdate({ lastPurchaseCost: 10 })).toEqual({
      $set: { lastPurchaseCost: 10 },
    });
  });

  it('addToSet null/undefined se ignora (equivale a sin addToSet)', () => {
    expect(buildProductUpdate({ price: 5 }, { supplier: undefined })).toEqual({
      $set: { price: 5 },
    });
    expect(buildProductUpdate({ price: 5 }, { supplier: null })).toEqual({
      $set: { price: 5 },
    });
  });

  it('con supplier genera un pipeline con $setUnion sobre el campo normalizado a array', () => {
    const update = buildProductUpdate({ lastPurchaseCost: 26.86 }, { supplier: 's1' });
    expect(Array.isArray(update)).toBe(true);
    const set = (update as any[])[0].$set;
    // setData va como $literal (evita interpretación de field paths)
    expect(set.lastPurchaseCost).toEqual({ $literal: 26.86 });
    // supplier: array-existente si ya es array; [] si missing/null; [valor] si es escalar (string legado)
    expect(set.supplier).toEqual({
      $setUnion: [
        {
          $cond: [
            { $eq: [{ $type: '$supplier' }, 'array'] },
            '$supplier',
            { $cond: [{ $in: [{ $type: '$supplier' }, ['missing', 'null']] }, [], ['$supplier']] },
          ],
        },
        ['s1'],
      ],
    });
  });
});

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
