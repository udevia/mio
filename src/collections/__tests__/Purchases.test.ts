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

// ─────────────────────────────────────────────────────────────────────────────
// Integridad: ciclo de vida, anulación con contra-asientos y delete bloqueado
// ─────────────────────────────────────────────────────────────────────────────
function makePurchasePayload(opts: { claimOk?: boolean; lotDoc?: any; docById?: any } = {}) {
  const selfModel = {
    findOneAndUpdate: jest.fn().mockResolvedValue(opts.claimOk === false ? null : { _id: 'c1' }),
    updateOne: jest.fn().mockResolvedValue({}),
    findById: jest.fn().mockResolvedValue(opts.docById ?? null),
  };
  const lotsModel = { findOne: jest.fn().mockResolvedValue(opts.lotDoc ?? null) };
  const payload = makeMockPayload({
    collections: {
      compras: { Model: selfModel },
      'inventory-lots': { Model: lotsModel },
    },
  });
  return { payload, selfModel, lotsModel };
}

describe('Purchases — ciclo de vida (beforeChange)', () => {
  const beforeChange = getHook(Purchases, 'beforeChange');

  it('bloquea completed→draft y edición de ítems tras completar', async () => {
    const { payload } = makePurchasePayload();
    const originalDoc = { id: 'c1', status: 'completed', items: [{ product: 'p1', quantity: 2 }] };
    await expect(
      beforeChange({ data: { status: 'draft' }, originalDoc, operation: 'update', req: makeReq(payload) })
    ).rejects.toThrow('no puede volver a Borrador');
    await expect(
      beforeChange({ data: { status: 'completed', items: [{ product: 'p1', quantity: 9, unitCost: 1 }] }, originalDoc, operation: 'update', req: makeReq(payload) })
    ).rejects.toThrow('No se pueden modificar los ítems');
  });

  it('bloquea cancelar un borrador', async () => {
    const { payload } = makePurchasePayload();
    await expect(
      beforeChange({ data: { status: 'cancelled' }, originalDoc: { status: 'draft' }, operation: 'update', req: makeReq(payload) })
    ).rejects.toThrow('Solo se puede anular un documento Completado');
  });
});

describe('Purchases — anulación (afterChange completed→cancelled)', () => {
  const afterChange = getHook(Purchases, 'afterChange');

  it('con recepción: repone RECEPTION primero y descarga el almacén destino del lote exacto', async () => {
    const { payload } = makePurchasePayload({ lotDoc: { _id: 'loteM' } });
    await afterChange({
      doc: {
        id: 'c1', status: 'cancelled', invoiceNumber: 'F-1', warehouse: 'MAIN', receptionSource: 'r1',
        items: [{ product: 'p1', quantity: 5, lotNumber: 'L-5' }, { product: 'px', quantity: 0 }, { product: null, quantity: 2 }],
      },
      previousDoc: { status: 'completed' },
      operation: 'update',
      req: makeReq(payload),
    });
    expect(payload.create).toHaveBeenCalledTimes(2);
    const first = payload.create.mock.calls[0][0].data;
    const second = payload.create.mock.calls[1][0].data;
    expect(first).toMatchObject({ type: 'in', warehouse: 'RECEPTION', concept: 'cancellation', quantity: 5, referenceDocument: 'Anulación Compra: F-1' });
    expect(second).toMatchObject({ type: 'out', warehouse: 'MAIN', concept: 'cancellation', quantity: 5, lot: 'loteM' });
  });

  it('sin recepción: solo descarga el almacén destino; doble anulación se omite', async () => {
    const { payload } = makePurchasePayload();
    await afterChange({
      doc: { id: 'c2', status: 'cancelled', invoiceNumber: 'F-2', items: [{ product: 'p1', quantity: 3 }] },
      previousDoc: { status: 'completed' },
      operation: 'update',
      req: makeReq(payload),
    });
    expect(payload.create).toHaveBeenCalledTimes(1);
    expect(payload.create.mock.calls[0][0].data).toMatchObject({ type: 'out', warehouse: 'MAIN', quantity: 3 });

    const second = makePurchasePayload({ claimOk: false });
    await afterChange({
      doc: { id: 'c2', status: 'cancelled', invoiceNumber: 'F-2', items: [{ product: 'p1', quantity: 3 }] },
      previousDoc: { status: 'completed' },
      operation: 'update',
      req: makeReq(second.payload),
    });
    expect(second.payload.create).not.toHaveBeenCalled();
  });

  it('fallo al anular libera el lock de reversión y propaga', async () => {
    const { payload, selfModel } = makePurchasePayload();
    payload.create.mockRejectedValue(new Error('sin stock en MAIN'));
    await expect(
      afterChange({
        doc: { id: 'c3', status: 'cancelled', invoiceNumber: 'F-3', items: [{ product: 'p1', quantity: 3 }] },
        previousDoc: { status: 'completed' },
        operation: 'update',
        req: makeReq(payload),
      })
    ).rejects.toThrow('No se pudo anular la compra');
    expect(selfModel.updateOne).toHaveBeenCalledWith({ _id: 'c3' }, { $set: { inventoryRevertedAt: null } });
  });
});

describe('Purchases — beforeDelete', () => {
  const beforeDelete = getHook(Purchases, 'beforeDelete');

  it('bloquea eliminar compras completadas y permite borradores', async () => {
    const blocked = makePurchasePayload({ docById: { status: 'completed' } });
    await expect(beforeDelete({ req: makeReq(blocked.payload), id: 'c1' })).rejects.toThrow('No se puede eliminar una compra');

    const draft = makePurchasePayload({ docById: { status: 'draft' } });
    await expect(beforeDelete({ req: makeReq(draft.payload), id: 'c2' })).resolves.toBeUndefined();
  });
});
