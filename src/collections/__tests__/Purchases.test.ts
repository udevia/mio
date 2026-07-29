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

  it('al bloquear una recepción ya importada, nombra la factura que la consumió', async () => {
    const payload = makeMockPayload();
    // La compra existente que ya usó la recepción.
    payload.find = jest.fn().mockResolvedValue({ docs: [{ id: 'c9', invoiceNumber: 'F-100' }] });
    await expect(
      beforeChange({
        data: { status: 'completed', receptionSource: 'r1', items: [{ product: 'p1', quantity: 1, unitCost: 5 }] },
        originalDoc: { id: 'c1', status: 'draft' },
        operation: 'update',
        req: makeReq(payload),
      })
    ).rejects.toThrow('ya fue importada en la factura F-100');
  });

  it('si la compra previa no tiene número de factura, cae a su id', async () => {
    const payload = makeMockPayload();
    payload.find = jest.fn().mockResolvedValue({ docs: [{ id: 'c9' }] });
    await expect(
      beforeChange({
        data: { status: 'completed', receptionSource: { id: 'r1' }, items: [{ product: 'p1', quantity: 1, unitCost: 5 }] },
        originalDoc: { id: 'c1', status: 'draft' },
        operation: 'update',
        req: makeReq(payload),
      })
    ).rejects.toThrow('ya fue importada en la compra c9');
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

  it('fallo al anular libera el lock Y restaura status a completed (no deja doc atascado)', async () => {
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
    // El fix clave: Payload ya commiteó 'cancelled'; restaurarlo evita el doc congelado.
    expect(selfModel.updateOne).toHaveBeenCalledWith({ _id: 'c3' }, { $set: { status: 'completed' } });
  });

  it('anular una compra sin pagos anula su CxP; con pagos la deja abierta', async () => {
    // sin pagos: pendingBalance == totalAmount → CxP a cancelled
    const noPay = makePurchasePayload();
    noPay.payload.find.mockResolvedValue({ docs: [{ id: 'cxp1', status: 'open', totalAmount: 100, pendingBalance: 100 }] });
    await afterChange({
      doc: { id: 'c8', status: 'cancelled', invoiceNumber: 'F-8', items: [{ product: 'p1', quantity: 1 }] },
      previousDoc: { status: 'completed' }, operation: 'update', req: makeReq(noPay.payload),
    });
    expect(noPay.payload.update).toHaveBeenCalledWith(expect.objectContaining({ collection: 'cxp', id: 'cxp1', data: expect.objectContaining({ status: 'cancelled' }) }));

    // con pagos: pendingBalance < totalAmount → NO se toca la CxP
    const withPay = makePurchasePayload();
    withPay.payload.find.mockResolvedValue({ docs: [{ id: 'cxp2', status: 'open', totalAmount: 100, pendingBalance: 40 }] });
    await afterChange({
      doc: { id: 'c9', status: 'cancelled', invoiceNumber: 'F-9', items: [{ product: 'p1', quantity: 1 }] },
      previousDoc: { status: 'completed' }, operation: 'update', req: makeReq(withPay.payload),
    });
    expect(withPay.payload.update).not.toHaveBeenCalledWith(expect.objectContaining({ collection: 'cxp' }));
  });
});

describe('Purchases — guard de anulación (beforeChange)', () => {
  const beforeChange = getHook(Purchases, 'beforeChange');

  const payloadWithStock = (stockMain: number) => makeMockPayload({
    collections: { productos: { Model: { findById: jest.fn().mockResolvedValue({ title: 'P', stockMain }) } } },
  });

  it('bloquea anular si el almacén destino ya no tiene la mercancía (evita reverso a medias)', async () => {
    await expect(
      beforeChange({
        data: { status: 'cancelled' },
        originalDoc: { id: 'c1', status: 'completed', warehouse: 'MAIN', items: [{ product: 'p1', quantity: 10 }] },
        operation: 'update',
        req: makeReq(payloadWithStock(3)),
      })
    ).rejects.toThrow('ya no tiene');
  });

  it('permite anular si hay stock suficiente en el destino e ignora ítems qty<=0', async () => {
    const data = { status: 'cancelled' };
    const out = await beforeChange({
      data,
      originalDoc: { id: 'c1', status: 'completed', warehouse: 'MAIN', items: [{ product: 'p1', quantity: 10 }, { product: 'p2', quantity: 0 }] },
      operation: 'update',
      req: makeReq(payloadWithStock(50)),
    });
    expect(out).toBe(data);
  });

  it('el error al procesar la CxP no aborta la anulación (solo se loguea)', async () => {
    const afterChange = getHook(Purchases, 'afterChange');
    const { payload } = makePurchasePayload();
    payload.find.mockRejectedValue(new Error('cxp caída')); // la búsqueda de CxP falla
    await expect(
      afterChange({
        doc: { id: 'c10', status: 'cancelled', invoiceNumber: 'F-10', items: [{ product: 'p1', quantity: 1 }] },
        previousDoc: { status: 'completed' }, operation: 'update', req: makeReq(payload),
      })
    ).resolves.toBeUndefined(); // no lanza: el reverso de stock ya ocurrió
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
