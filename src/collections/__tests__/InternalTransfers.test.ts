import InternalTransfers from '../InternalTransfers';
import { makeMockPayload, makeReq, getHook, findField } from '../../__tests__/helpers';

describe('InternalTransfers — access', () => {
  const acc = InternalTransfers.access as any;
  const SA = { collection: 'admins', role: { isSuperAdmin: true } };
  it('read/create/update requieren permiso; delete solo admins', async () => {
    expect(await acc.read({ req: { user: SA } })).toBe(true);
    expect(await acc.create({ req: { user: null } })).toBe(false);
    expect(await acc.update({ req: { user: SA } })).toBe(true);
    expect(await acc.delete({ req: { user: SA } })).toBe(true);
    expect(await acc.delete({ req: { user: { collection: 'users' } } })).toBe(false);
  });
});

// payload con los Models crudos que usan los locks de integridad y la anulación
function makeTransferPayload(overrides: Record<string, any> = {}, opts: { claimOk?: boolean; inMoves?: any[] } = {}) {
  const selfModel = {
    findOneAndUpdate: jest.fn().mockResolvedValue(opts.claimOk === false ? null : { _id: 'doc1' }),
    updateOne: jest.fn().mockResolvedValue({}),
    findById: jest.fn().mockResolvedValue(null),
  };
  const movementsModel = { find: jest.fn().mockResolvedValue(opts.inMoves ?? []) };
  const payload = makeMockPayload({
    collections: {
      'internal-transfers': { Model: selfModel },
      'inventory-movements': { Model: movementsModel },
    },
    ...overrides,
  });
  return { payload, selfModel, movementsModel };
}

describe('InternalTransfers — afterChange (Kardex dual)', () => {
  const afterChange = getHook(InternalTransfers, 'afterChange');

  it('no hace nada si no pasó a completed', async () => {
    const { payload } = makeTransferPayload();
    await afterChange({
      doc: { status: 'draft', items: [{ product: 'p1', quantity: 5 }] },
      previousDoc: { status: 'draft' },
      operation: 'update',
      req: makeReq(payload),
    });
    expect(payload.create).not.toHaveBeenCalled();
  });

  it('genera salida + entrada por cada item válido; omite qty<=0 y sin product', async () => {
    const { payload, selfModel } = makeTransferPayload();
    await afterChange({
      doc: {
        id: 't1',
        status: 'completed',
        fromWarehouse: 'MAIN',
        toWarehouse: 'SHOWROOM',
        notes: 'x',
        items: [
          { product: 'p1', quantity: 4 },
          { product: 'p2', quantity: 0 }, // omitido
          { product: undefined, quantity: 2 }, // omitido
        ],
      },
      previousDoc: { status: 'draft' },
      operation: 'update',
      req: makeReq(payload),
    });
    expect(payload.create).toHaveBeenCalledTimes(2);
    const out = payload.create.mock.calls[0][0].data;
    const inn = payload.create.mock.calls[1][0].data;
    expect(out.type).toBe('out');
    expect(out.warehouse).toBe('MAIN');
    expect(inn.type).toBe('in');
    expect(inn.warehouse).toBe('SHOWROOM');
    // Reclamó el lock de aplicación
    expect(selfModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 't1', inventoryProcessedAt: null },
      { $set: { inventoryProcessedAt: expect.any(Date) } }
    );
  });

  it('idempotencia: si el lock ya fue reclamado no genera movimientos (re-completado)', async () => {
    const { payload } = makeTransferPayload({}, { claimOk: false });
    await afterChange({
      doc: { id: 't1', status: 'completed', fromWarehouse: 'MAIN', toWarehouse: 'SHOWROOM', items: [{ product: 'p1', quantity: 4 }] },
      previousDoc: { status: 'draft' },
      operation: 'update',
      req: makeReq(payload),
    });
    expect(payload.create).not.toHaveBeenCalled();
  });

  it('la entrada replica los lotes que salieron del origen (lotDetails)', async () => {
    const { payload } = makeTransferPayload();
    payload.create
      .mockResolvedValueOnce({ id: 'out1', lotDetails: [{ lot: 'l1', lotNumber: 'L1', quantity: 3 }, { lot: 'l2', lotNumber: 'L2', quantity: 1 }] })
      .mockResolvedValue({ id: 'other' });
    payload.findByID.mockResolvedValue({ id: 'l1', expiryDate: '2026-12-01' });
    await afterChange({
      doc: { id: 't1', status: 'completed', fromWarehouse: 'MAIN', toWarehouse: 'SHOWROOM', items: [{ product: 'p1', quantity: 4 }] },
      previousDoc: { status: 'draft' },
      operation: 'update',
      req: makeReq(payload),
    });
    // 1 OUT + 2 IN (uno por lote)
    expect(payload.create).toHaveBeenCalledTimes(3);
    const in1 = payload.create.mock.calls[1][0].data;
    const in2 = payload.create.mock.calls[2][0].data;
    expect(in1).toMatchObject({ type: 'in', warehouse: 'SHOWROOM', lotNumber: 'L1', quantity: 3 });
    expect(in2).toMatchObject({ type: 'in', warehouse: 'SHOWROOM', lotNumber: 'L2', quantity: 1 });
  });

  it('resuelve producto objeto y funciona sin req.user', async () => {
    const { payload } = makeTransferPayload();
    await afterChange({
      doc: {
        id: 't2',
        status: 'completed',
        fromWarehouse: 'MAIN',
        toWarehouse: 'RECEPTION',
        items: [{ product: { id: 'p7' }, quantity: 1 }],
      },
      previousDoc: {},
      operation: 'update',
      req: makeReq(payload, { user: null }),
    });
    expect(payload.create.mock.calls[0][0].data.product).toBe('p7');
    expect(payload.create.mock.calls[0][0].data.user).toBeNull();
  });

  it('si el IN falla tras el OUT: compensa el OUT, libera el lock y vuelve a draft', async () => {
    const { payload, selfModel } = makeTransferPayload();
    payload.create
      .mockResolvedValueOnce({ id: 'out1', lotDetails: [] }) // OUT ok
      .mockRejectedValueOnce(new Error('boom IN'))           // IN falla
      .mockResolvedValue({ id: 'comp' });                    // compensaciones ok
    await expect(
      afterChange({
        doc: { id: 't3', status: 'completed', fromWarehouse: 'MAIN', toWarehouse: 'DAMAGED', items: [{ product: 'p1', quantity: 2 }] },
        previousDoc: { status: 'draft' },
        operation: 'update',
        req: makeReq(payload),
      })
    ).rejects.toThrow('Error procesando traspaso: boom IN');
    // Compensación: 'in' de vuelta al origen (el stock no se pierde)
    const comp = payload.create.mock.calls[2][0].data;
    expect(comp).toMatchObject({ type: 'in', warehouse: 'MAIN', concept: 'cancellation', quantity: 2 });
    // Lock liberado + status devuelto a draft con Model crudo
    expect(selfModel.updateOne).toHaveBeenCalledWith({ _id: 't3' }, { $set: { inventoryProcessedAt: null } });
    expect(selfModel.updateOne).toHaveBeenCalledWith({ _id: 't3' }, { $set: { status: 'draft' } });
  });

  it('tolera fallos en la compensación y en el retorno a draft; lote sin info de vencimiento no rompe', async () => {
    const { payload, selfModel } = makeTransferPayload();
    payload.create
      .mockResolvedValueOnce({ id: 'out1', lotDetails: [{ lot: 'l1', lotNumber: 'L1', quantity: 2 }] }) // OUT ok
      .mockRejectedValueOnce(new Error('boom IN'))   // IN falla
      .mockRejectedValue(new Error('comp falla'));   // compensaciones fallan
    payload.findByID.mockRejectedValue(new Error('lote no existe')); // .catch(() => null)
    selfModel.updateOne.mockRejectedValue(new Error('draft falla'));
    await expect(
      afterChange({
        doc: { id: 't7', status: 'completed', fromWarehouse: 'MAIN', toWarehouse: 'SHOWROOM', items: [{ product: 'p1', quantity: 2 }] },
        previousDoc: { status: 'draft' },
        operation: 'update',
        req: makeReq(payload),
      })
    ).rejects.toThrow('Error procesando traspaso: boom IN');
  });

  it('anulación: repone origen primero y descarga destino lote a lote', async () => {
    // movModel.find es crudo (sin populate): m.lot es ObjectId → String(m.lot) da el hex.
    // Simulamos con un objeto cuyo toString() devuelve el id, como hace un ObjectId real.
    const objIdLike = (hex: string) => ({ toString: () => hex });
    const inMoves = [
      { lot: 'lotD1', quantity: 3 },
      { lot: objIdLike('lotD2'), quantity: 1 },
    ];
    const { payload } = makeTransferPayload({}, { inMoves });
    await afterChange({
      doc: { id: 't4', status: 'cancelled', fromWarehouse: 'MAIN', toWarehouse: 'SHOWROOM', items: [{ product: 'p1', quantity: 4 }, { product: 'p2', quantity: 0 }, { product: undefined, quantity: 3 }] },
      previousDoc: { status: 'completed' },
      operation: 'update',
      req: makeReq(payload),
    });
    expect(payload.create).toHaveBeenCalledTimes(3);
    const first = payload.create.mock.calls[0][0].data;
    expect(first).toMatchObject({ type: 'in', warehouse: 'MAIN', concept: 'cancellation', quantity: 4 });
    const outD1 = payload.create.mock.calls[1][0].data;
    const outD2 = payload.create.mock.calls[2][0].data;
    expect(outD1).toMatchObject({ type: 'out', warehouse: 'SHOWROOM', lot: 'lotD1', quantity: 3 });
    expect(outD2).toMatchObject({ type: 'out', warehouse: 'SHOWROOM', lot: 'lotD2', quantity: 1 });
  });

  it('anulación legacy (sin lotes en destino) descarga solo bucket, y doble anulación se omite', async () => {
    const { payload } = makeTransferPayload({}, { inMoves: [] });
    await afterChange({
      doc: { id: 't5', status: 'cancelled', fromWarehouse: 'MAIN', toWarehouse: 'SHOWROOM', items: [{ product: 'p1', quantity: 2 }] },
      previousDoc: { status: 'completed' },
      operation: 'update',
      req: makeReq(payload),
    });
    expect(payload.create).toHaveBeenCalledTimes(2); // in origen + out destino sin lote
    expect(payload.create.mock.calls[1][0].data.lot).toBeUndefined();

    // Doble anulación: claim de reversión rechazado → nada
    const second = makeTransferPayload({}, { claimOk: false });
    await afterChange({
      doc: { id: 't5', status: 'cancelled', fromWarehouse: 'MAIN', toWarehouse: 'SHOWROOM', items: [{ product: 'p1', quantity: 2 }] },
      previousDoc: { status: 'completed' },
      operation: 'update',
      req: makeReq(second.payload),
    });
    expect(second.payload.create).not.toHaveBeenCalled();
  });

  it('anulación con fallo: libera el lock de reversión y propaga', async () => {
    const { payload, selfModel } = makeTransferPayload({}, { inMoves: [] });
    payload.create.mockRejectedValue(new Error('sin stock'));
    await expect(
      afterChange({
        doc: { id: 't6', status: 'cancelled', fromWarehouse: 'MAIN', toWarehouse: 'SHOWROOM', items: [{ product: 'p1', quantity: 2 }] },
        previousDoc: { status: 'completed' },
        operation: 'update',
        req: makeReq(payload),
      })
    ).rejects.toThrow('Error revirtiendo el traspaso t6');
    expect(selfModel.updateOne).toHaveBeenCalledWith({ _id: 't6' }, { $set: { inventoryRevertedAt: null } });
    expect(selfModel.updateOne).toHaveBeenCalledWith({ _id: 't6' }, { $set: { status: 'completed' } });
  });
});

describe('InternalTransfers — ciclo de vida y delete', () => {
  const beforeChange = getHook(InternalTransfers, 'beforeChange');
  const beforeDelete = getHook(InternalTransfers, 'beforeDelete');

  it('bloquea completed→draft (el toggle re-disparaba el traspaso completo)', () => {
    expect(() =>
      beforeChange({
        data: { status: 'draft' },
        originalDoc: { status: 'completed', inventoryProcessedAt: new Date() },
        operation: 'update',
      })
    ).toThrow('no puede volver a Borrador');
  });

  it('bloquea cancelar un borrador y editar un cancelado', () => {
    expect(() =>
      beforeChange({ data: { status: 'cancelled' }, originalDoc: { status: 'draft' }, operation: 'update' })
    ).toThrow('Solo se puede anular un documento Completado');
    expect(() =>
      beforeChange({ data: { notes: 'x' }, originalDoc: { status: 'cancelled' }, operation: 'update' })
    ).toThrow('Documento anulado');
  });

  it('bloquea cambiar ítems/almacenes tras aplicar inventario', () => {
    const originalDoc = { status: 'completed', inventoryProcessedAt: new Date(), fromWarehouse: 'MAIN', items: [{ product: 'p1', quantity: 2 }] };
    expect(() =>
      beforeChange({ data: { status: 'completed', items: [{ product: 'p1', quantity: 9 }] }, originalDoc, operation: 'update' })
    ).toThrow('No se pueden modificar los ítems');
    expect(() =>
      beforeChange({ data: { status: 'completed', fromWarehouse: 'SHOWROOM' }, originalDoc, operation: 'update' })
    ).toThrow('No se puede modificar "fromWarehouse"');
  });

  it('permite editar borradores y crear normalmente', () => {
    const data = { status: 'draft', items: [{ product: 'p1', quantity: 2 }] };
    expect(beforeChange({ data, originalDoc: { status: 'draft' }, operation: 'update' })).toBe(data);
    expect(beforeChange({ data, originalDoc: undefined, operation: 'create' })).toBe(data);
  });

  it('beforeDelete bloquea traspasos con inventario aplicado y permite borradores', async () => {
    const { payload } = (() => {
      const selfModel = {
        findById: jest.fn()
          .mockResolvedValueOnce({ status: 'completed', inventoryProcessedAt: new Date() })
          .mockResolvedValueOnce({ status: 'draft' })
          .mockResolvedValueOnce(null),
        findOneAndUpdate: jest.fn(),
        updateOne: jest.fn(),
      };
      return { payload: makeMockPayload({ collections: { 'internal-transfers': { Model: selfModel } } }) };
    })();
    await expect(beforeDelete({ req: makeReq(payload), id: 't1' })).rejects.toThrow('No se puede eliminar un traspaso');
    await expect(beforeDelete({ req: makeReq(payload), id: 't2' })).resolves.toBeUndefined();
    await expect(beforeDelete({ req: makeReq(payload), id: 't3' })).resolves.toBeUndefined();
  });
});

describe('InternalTransfers — validaciones de campos', () => {
  it('toWarehouse rechaza origen == destino', () => {
    const to = findField(InternalTransfers, 'toWarehouse');
    expect(to.validate('MAIN', { data: { fromWarehouse: 'MAIN' } })).toBe(
      'El almacén de destino no puede ser igual al de origen.'
    );
    expect(to.validate('SHOWROOM', { data: { fromWarehouse: 'MAIN' } })).toBe(true);
  });

  it('items.quantity rechaza <= 0 y redondea', () => {
    const items = findField(InternalTransfers, 'items');
    const qty = (items.fields[0].fields as any[]).find((f) => f.name === 'quantity');
    expect(qty.validate(0)).toBe('La cantidad a traspasar debe ser mayor a 0 (se recibio 0). No se permiten traspasos vacios.');
    expect(qty.validate(-5)).toBe('La cantidad a traspasar debe ser mayor a 0 (se recibio -5). No se permiten traspasos vacios.');
    expect(qty.validate(5)).toBe(true);
    expect(qty.hooks.beforeChange[0]({ value: 3.00001 })).toBe(3);
  });
});
