import InventoryAdjustments from '../InventoryAdjustments';
import { makeMockPayload, makeReq, getHook, findField } from '../../__tests__/helpers';

describe('InventoryAdjustments — access', () => {
  const acc = InventoryAdjustments.access as any;
  const SA = { collection: 'admins', role: { isSuperAdmin: true } };
  it('read/create/update requieren permiso; delete solo admins', async () => {
    expect(await acc.read({ req: { user: SA } })).toBe(true);
    expect(await acc.create({ req: { user: null } })).toBe(false);
    expect(await acc.update({ req: { user: SA } })).toBe(true);
    expect(await acc.delete({ req: { user: SA } })).toBe(true);
    expect(await acc.delete({ req: { user: { collection: 'users' } } })).toBe(false);
  });
});

describe('InventoryAdjustments — beforeChange (totalItems)', () => {
  const beforeChange = getHook(InventoryAdjustments, 'beforeChange');

  it('suma cantidades de items en totalItems (redondeado)', () => {
    const out = beforeChange({ data: { items: [{ quantity: 1.11115 }, { quantity: 2 }] } });
    expect(out.totalItems).toBeCloseTo(3.1112, 4);
  });

  it('sin items no rompe', () => {
    const out = beforeChange({ data: {} });
    expect(out.totalItems).toBeUndefined();
  });
});

// payload con el Model crudo que usan los locks de integridad
function makeAdjPayload(overrides: Record<string, any> = {}, opts: { claimOk?: boolean } = {}) {
  const selfModel = {
    findOneAndUpdate: jest.fn().mockResolvedValue(opts.claimOk === false ? null : { _id: 'doc1' }),
    updateOne: jest.fn().mockResolvedValue({}),
    findById: jest.fn().mockResolvedValue(null),
  };
  const payload = makeMockPayload({
    collections: { 'inventory-adjustments': { Model: selfModel } },
    ...overrides,
  });
  return { payload, selfModel };
}

describe('InventoryAdjustments — afterChange (genera Kardex)', () => {
  const afterChange = getHook(InventoryAdjustments, 'afterChange');

  it('no hace nada si no pasó a completed', async () => {
    const { payload } = makeAdjPayload();
    await afterChange({
      doc: { status: 'draft', items: [{ product: 'p1', quantity: 5 }] },
      previousDoc: { status: 'draft' },
      operation: 'update',
      req: makeReq(payload),
    });
    expect(payload.create).not.toHaveBeenCalled();
  });

  it('genera movimiento "in" para increase_adjustment y omite qty<=0 y sin product', async () => {
    const { payload } = makeAdjPayload();
    await afterChange({
      doc: {
        id: 'adj1',
        status: 'completed',
        type: 'increase_adjustment',
        warehouse: 'MAIN',
        items: [
          { product: 'p1', quantity: 5 },
          { product: 'p2', quantity: 0 }, // omitido
          { product: undefined, quantity: 3 }, // omitido
        ],
      },
      previousDoc: { status: 'draft' },
      operation: 'update',
      req: makeReq(payload),
    });
    expect(payload.create).toHaveBeenCalledTimes(1);
    const arg = payload.create.mock.calls[0][0];
    expect(arg.collection).toBe('inventory-movements');
    expect(arg.data.type).toBe('in');
    expect(arg.data.concept).toBe('increase_adjustment');
    expect(arg.data.product).toBe('p1');
  });

  it('genera movimiento "out" para shrinkage y resuelve producto objeto', async () => {
    const { payload } = makeAdjPayload();
    await afterChange({
      doc: {
        id: 'adj2',
        status: 'completed',
        type: 'shrinkage',
        items: [{ product: { id: 'p9' }, quantity: 2 }],
      },
      previousDoc: { status: 'draft' },
      operation: 'update',
      req: makeReq(payload, { user: null }),
    });
    const arg = payload.create.mock.calls[0][0];
    expect(arg.data.type).toBe('out');
    expect(arg.data.product).toBe('p9');
    expect(arg.data.warehouse).toBe('MAIN'); // default
  });

  it('propaga error si falla la creación de Kardex, libera el lock y vuelve a draft', async () => {
    const { payload, selfModel } = makeAdjPayload({
      create: jest.fn().mockRejectedValue(new Error("Stock insuficiente en el almacen 'MAIN' para procesar la salida de 999 unidades del producto 'VINAGRE HEINZ 500ML'.")),
    });
    await expect(
      afterChange({
        doc: { id: 'adj3', status: 'completed', type: 'increase_adjustment', items: [{ product: 'p1', quantity: 1 }] },
        previousDoc: { status: 'draft' },
        operation: 'update',
        req: makeReq(payload),
      })
    // El mensaje del motor pasa TAL CUAL: ya nombra el producto y el almacen, y
    // prefijarle el ObjectId lo repetia ("...del producto p1: ...del producto 'VINAGRE'").
    ).rejects.toThrow("Stock insuficiente en el almacen 'MAIN' para procesar la salida de 999 unidades del producto 'VINAGRE HEINZ 500ML'.");
    expect(selfModel.updateOne).toHaveBeenCalledWith({ _id: 'adj3' }, { $set: { inventoryProcessedAt: null } });
    expect(selfModel.updateOne).toHaveBeenCalledWith({ _id: 'adj3' }, { $set: { status: 'draft' } });
  });

  it('compensa los movimientos ya aplicados cuando falla un item posterior', async () => {
    const { payload } = makeAdjPayload();
    payload.create
      .mockResolvedValueOnce({ id: 'm1' })                 // item 1 OK
      .mockRejectedValueOnce(new Error('boom item 2'))     // item 2 falla
      .mockResolvedValue({ id: 'comp' });                  // compensación OK
    await expect(
      afterChange({
        doc: { id: 'adj4', status: 'completed', type: 'increase_adjustment', warehouse: 'MAIN', items: [{ product: 'p1', quantity: 5 }, { product: 'p2', quantity: 3 }] },
        previousDoc: { status: 'draft' },
        operation: 'update',
        req: makeReq(payload),
      })
    ).rejects.toThrow('boom item 2');
    // Compensación: reverso 'out' del item 1 que sí entró
    const comp = payload.create.mock.calls[2][0].data;
    expect(comp).toMatchObject({ product: 'p1', type: 'out', concept: 'cancellation', quantity: 5 });
  });

  it('tolera fallos en la propia compensación y en el retorno a draft (solo loguea)', async () => {
    const { payload, selfModel } = makeAdjPayload();
    payload.create
      .mockResolvedValueOnce({ id: 'm1' })
      .mockRejectedValueOnce(new Error('boom'))
      .mockRejectedValue(new Error('comp también falla'));
    selfModel.updateOne.mockRejectedValue(new Error('draft falla'));
    await expect(
      afterChange({
        doc: { id: 'adj7', status: 'completed', type: 'increase_adjustment', items: [{ product: 'p1', quantity: 5 }, { product: 'p2', quantity: 3 }] },
        previousDoc: { status: 'draft' },
        operation: 'update',
        req: makeReq(payload),
      })
    ).rejects.toThrow('boom'); // propaga el error original, no el de la compensación
  });

  it('no reprocesa si ya estaba completed', async () => {
    const { payload } = makeAdjPayload();
    await afterChange({
      doc: { status: 'completed', items: [{ product: 'p1', quantity: 1 }] },
      previousDoc: { status: 'completed' },
      operation: 'update',
      req: makeReq(payload),
    });
    expect(payload.create).not.toHaveBeenCalled();
  });

  it('idempotencia: lock ya reclamado (completed→draft→completed) no duplica', async () => {
    const { payload } = makeAdjPayload({}, { claimOk: false });
    await afterChange({
      doc: { id: 'adj1', status: 'completed', type: 'increase_adjustment', items: [{ product: 'p1', quantity: 5 }] },
      previousDoc: { status: 'draft' },
      operation: 'update',
      req: makeReq(payload),
    });
    expect(payload.create).not.toHaveBeenCalled();
  });

  it('anulación: completed→cancelled genera contra-asientos una sola vez', async () => {
    const { payload } = makeAdjPayload();
    await afterChange({
      doc: { id: 'adj5', status: 'cancelled', type: 'increase_adjustment', warehouse: 'MAIN', items: [{ product: 'p1', quantity: 5 }, { product: 'p2', quantity: 0 }, { product: undefined, quantity: 3 }] },
      previousDoc: { status: 'completed' },
      operation: 'update',
      req: makeReq(payload),
    });
    const arg = payload.create.mock.calls[0][0].data;
    // El ajuste fue 'in' → el contra-asiento es 'out'
    expect(arg).toMatchObject({ product: 'p1', type: 'out', concept: 'cancellation', quantity: 5, referenceDocument: 'Anulación Ajuste: adj5' });

    // Doble anulación: claim rechazado → nada
    const second = makeAdjPayload({}, { claimOk: false });
    await afterChange({
      doc: { id: 'adj5', status: 'cancelled', type: 'increase_adjustment', items: [{ product: 'p1', quantity: 5 }] },
      previousDoc: { status: 'completed' },
      operation: 'update',
      req: makeReq(second.payload),
    });
    expect(second.payload.create).not.toHaveBeenCalled();
  });

  it('anulación de descargo (out) repone con "in" y con fallo libera el lock', async () => {
    const { payload, selfModel } = makeAdjPayload();
    payload.create.mockRejectedValue(new Error('sin stock'));
    await expect(
      afterChange({
        doc: { id: 'adj6', status: 'cancelled', type: 'shrinkage', items: [{ product: 'p1', quantity: 2 }] },
        previousDoc: { status: 'completed' },
        operation: 'update',
        req: makeReq(payload),
      })
    ).rejects.toThrow('Error revirtiendo el ajuste adj6');
    expect(payload.create.mock.calls[0][0].data.type).toBe('in'); // shrinkage=out → reverso in
    expect(selfModel.updateOne).toHaveBeenCalledWith({ _id: 'adj6' }, { $set: { inventoryRevertedAt: null } });
    expect(selfModel.updateOne).toHaveBeenCalledWith({ _id: 'adj6' }, { $set: { status: 'completed' } });
  });
});

describe('InventoryAdjustments — ciclo de vida y delete', () => {
  const beforeChange = getHook(InventoryAdjustments, 'beforeChange');
  const beforeDelete = getHook(InventoryAdjustments, 'beforeDelete');

  it('bloquea completed→draft y edición de ítems tras aplicar', () => {
    const originalDoc = { status: 'completed', inventoryProcessedAt: new Date(), warehouse: 'MAIN', items: [{ product: 'p1', quantity: 2 }] };
    expect(() => beforeChange({ data: { status: 'draft' }, originalDoc, operation: 'update' })).toThrow('no puede volver a Borrador');
    expect(() =>
      beforeChange({ data: { status: 'completed', items: [{ product: 'p1', quantity: 3 }] }, originalDoc, operation: 'update' })
    ).toThrow('No se pueden modificar los ítems');
    expect(() =>
      beforeChange({ data: { status: 'completed', warehouse: 'SHOWROOM' }, originalDoc, operation: 'update' })
    ).toThrow('No se puede modificar "warehouse"');
  });

  it('beforeDelete bloquea ajustes aplicados (incluye legacy sin flag) y permite revertidos', async () => {
    const selfModel = {
      findById: jest.fn()
        .mockResolvedValueOnce({ status: 'completed' }) // legacy: sin flag pero completado
        .mockResolvedValueOnce({ status: 'cancelled', inventoryProcessedAt: new Date(), inventoryRevertedAt: new Date() }),
      findOneAndUpdate: jest.fn(),
      updateOne: jest.fn(),
    };
    const payload = makeMockPayload({ collections: { 'inventory-adjustments': { Model: selfModel } } });
    await expect(beforeDelete({ req: makeReq(payload), id: 'a1' })).rejects.toThrow('No se puede eliminar un ajuste');
    await expect(beforeDelete({ req: makeReq(payload), id: 'a2' })).resolves.toBeUndefined();
  });
});

describe('InventoryAdjustments — validaciones de campos', () => {
  it('items.quantity rechaza <= 0 y acepta > 0', () => {
    const items = findField(InventoryAdjustments, 'items');
    const qty = (items.fields[0].fields as any[]).find((f) => f.name === 'quantity');
    expect(qty.validate(0)).toBe('La cantidad a ajustar debe ser mayor a 0 (se recibio 0).');
    expect(qty.validate(-1)).toBe('La cantidad a ajustar debe ser mayor a 0 (se recibio -1).');
    expect(qty.validate(undefined as any)).toBe('La cantidad a ajustar debe ser mayor a 0 (se recibio vacio).');
    expect(qty.validate(3)).toBe(true);
    // hook beforeChange del campo redondea
    expect(qty.hooks.beforeChange[0]({ value: 2.111159 })).toBeCloseTo(2.1112, 4);
  });

  it('totalItems.beforeChange redondea el valor', () => {
    const total = findField(InventoryAdjustments, 'totalItems');
    expect(total.hooks.beforeChange[0]({ value: 5.99999 })).toBe(6);
  });
});
