import InventoryMovements from '../InventoryMovements';
import { makeMockPayload, makeReq, getHook } from '../../__tests__/helpers';

// Helper: query encadenable .sort() -> Promise<result>
const chain = (result: any) => ({ sort: jest.fn().mockResolvedValue(result) });

// Construye un payload mock con los Models de Mongoose que usa el hook.
function makePayloadWithModels(opts: {
  productBefore?: any;
  exists?: boolean;
  findByID?: any;
  availableLots?: any[];
  originalMove?: any;
} = {}) {
  const productosModel = {
    findOneAndUpdate: jest.fn().mockResolvedValue(opts.productBefore ?? null),
    exists: jest.fn().mockResolvedValue(opts.exists ?? false),
    updateOne: jest.fn().mockResolvedValue({}),
    find: jest.fn().mockResolvedValue([]), // usado por recalc de combos (fire-and-forget)
    findById: jest.fn().mockResolvedValue(null),
  };
  const lotsModel = {
    findOneAndUpdate: jest.fn().mockResolvedValue({ _id: 'lotX' }),
    updateOne: jest.fn().mockResolvedValue({}),
    find: jest.fn().mockReturnValue(chain(opts.availableLots ?? [])),
    findOne: jest.fn().mockReturnValue(chain(null)),
    create: jest.fn().mockResolvedValue({ _id: 'lotNew' }),
  };
  const movementsModel = {
    findOne: jest.fn().mockReturnValue(chain(opts.originalMove ?? null)),
  };

  const payload = makeMockPayload({
    findByID: jest.fn().mockResolvedValue(
      opts.findByID === undefined
        ? { id: 'p1', title: 'Prod', allowDecimals: true }
        : opts.findByID
    ),
    collections: {
      productos: { Model: productosModel },
      'inventory-lots': { Model: lotsModel },
      'inventory-movements': { Model: movementsModel },
    },
  });
  return { payload, productosModel, lotsModel, movementsModel };
}

const beforeChange = getHook(InventoryMovements, 'beforeChange');

describe('InventoryMovements — access (historial inmutable)', () => {
  const acc = InventoryMovements.access as any;
  it('lectura: backoffice sí, storefront/guest no; create/update/delete bloqueados', async () => {
    // Roles operativos del backoffice pueden leer el Kardex
    expect(await acc.read({ req: { user: { id: 'v', collection: 'vendedores' } } })).toBe(true);
    expect(await acc.read({ req: { user: { id: 's', collection: 'supervisores' } } })).toBe(true);
    // Guest y cliente del storefront (users) NO pueden leer el Kardex (fuga cerrada)
    expect(await acc.read({ req: { user: null } })).toBe(false);
    expect(await acc.read({ req: { user: { id: 'c', collection: 'users' } } })).toBe(false);
    expect(acc.create()).toBe(false);
    expect(acc.update()).toBe(false);
    expect(acc.delete()).toBe(false);
  });
});

describe('InventoryMovements — beforeChange (no-create)', () => {
  it('no procesa cuando operation != create', async () => {
    const { payload } = makePayloadWithModels();
    const data = { type: 'in', quantity: 5, product: 'p1' };
    const out = await beforeChange({ data, operation: 'update', req: makeReq(payload) });
    expect(out).toBe(data);
    expect(payload.findByID).not.toHaveBeenCalled();
  });
});

describe('InventoryMovements — validaciones previas', () => {
  it('rechaza cantidad <= 0', async () => {
    const { payload } = makePayloadWithModels();
    await expect(
      beforeChange({ data: { type: 'in', quantity: 0, product: 'p1', concept: 'purchase' }, operation: 'create', req: makeReq(payload) })
    ).rejects.toThrow('La cantidad del movimiento debe ser mayor a cero.');
  });

  it('rechaza producto inexistente', async () => {
    const { payload } = makePayloadWithModels({ findByID: null });
    await expect(
      beforeChange({ data: { type: 'in', quantity: 5, product: 'p1', concept: 'purchase' }, operation: 'create', req: makeReq(payload) })
    ).rejects.toThrow('Producto p1 no encontrado.');
  });

  it('rechaza decimales en producto entero', async () => {
    const { payload } = makePayloadWithModels({ findByID: { id: 'p1', title: 'Entero', allowDecimals: false } });
    await expect(
      beforeChange({ data: { type: 'in', quantity: 1.5, product: 'p1', concept: 'purchase' }, operation: 'create', req: makeReq(payload) })
    ).rejects.toThrow('no permite cantidades con decimales');
  });
});

describe('InventoryMovements — guard atómico de stock', () => {
  it('salida con guard $gte en el bucket del almacén', async () => {
    const { payload, productosModel } = makePayloadWithModels({
      productBefore: { quantity: 10, stockMain: 10, kardexSequence: 3 },
      availableLots: [{ _id: 'l1', quantity: 10, lotNumber: 'L1' }],
    });
    await beforeChange({
      data: { type: 'out', quantity: 4, product: 'p1', concept: 'order', warehouse: 'MAIN' },
      operation: 'create',
      req: makeReq(payload),
    });
    const query = productosModel.findOneAndUpdate.mock.calls[0][0];
    expect(query._id).toBe('p1');
    expect(query.stockMain).toEqual({ $gte: 4 }); // guard atómico
  });

  it('stock insuficiente (findOneAndUpdate null pero producto existe) -> throw', async () => {
    const { payload } = makePayloadWithModels({ productBefore: null, exists: true });
    await expect(
      beforeChange({
        data: { type: 'out', quantity: 5, product: 'p1', concept: 'order', warehouse: 'MAIN' },
        operation: 'create',
        req: makeReq(payload),
      })
    ).rejects.toThrow('Stock insuficiente');
  });

  it('producto inaccesible (null y no existe) -> throw', async () => {
    const { payload } = makePayloadWithModels({ productBefore: null, exists: false });
    await expect(
      beforeChange({
        data: { type: 'out', quantity: 5, product: 'p1', concept: 'order', warehouse: 'MAIN' },
        operation: 'create',
        req: makeReq(payload),
      })
    ).rejects.toThrow('no encontrado o inaccesible');
  });
});

describe('InventoryMovements — entrada exitosa', () => {
  it('calcula secuencia/stock y asigna usuario de sesión', async () => {
    const { payload } = makePayloadWithModels({
      productBefore: { quantity: 10, stockMain: 10, kardexSequence: 5 },
    });
    const data: any = { type: 'in', quantity: 1, product: 'p1', concept: 'purchase' };
    const out = await beforeChange({ data, operation: 'create', req: makeReq(payload) });
    expect(out.sequenceNumber).toBe(6);
    expect(out.previousStock).toBe(10);
    expect(out.newStock).toBe(11);
    expect(out.quantity).toBe(1); // delta con signo positivo
    expect(out.warehousePreviousStock).toBe(10);
    expect(out.warehouseNewStock).toBe(11);
    // usuario tomado de la sesión
    expect(out.user).toEqual({ relationTo: 'admins', value: 'user1' });
  });

  it('entrada con lotNumber crea/actualiza el lote (upsert) y asigna data.lot', async () => {
    const { payload, lotsModel } = makePayloadWithModels({
      productBefore: { quantity: 0, stockMain: 0, kardexSequence: 0 },
    });
    const data: any = { type: 'in', quantity: 3, product: 'p1', concept: 'reception', warehouse: 'RECEPTION', lotNumber: 'LOTE-1' };
    const out = await beforeChange({ data, operation: 'create', req: makeReq(payload) });
    expect(lotsModel.findOneAndUpdate).toHaveBeenCalled();
    expect(out.lot).toBe('lotX');
  });
});

describe('InventoryMovements — recálculo reactivo de combos', () => {
  it('recalcula stock/costo de combos que contienen el producto', async () => {
    const { payload, productosModel } = makePayloadWithModels({
      productBefore: { quantity: 5, stockMain: 5, kardexSequence: 0 },
    });
    // La recalc dispara productModel.find; devolvemos un combo que contiene p1
    productosModel.find.mockResolvedValue([
      { _id: 'combo1', title: 'Combo', price: 100, profitMargin: 10, comboProducts: [{ product: 'p1', quantity: 2 }] },
    ]);
    productosModel.findById.mockResolvedValue({ stockMain: 10, stockReception: 4, stockShowroom: 0, stockDamaged: 0, lastPurchaseCost: 20 });

    await beforeChange({
      data: { type: 'in', quantity: 1, product: 'p1', concept: 'purchase' },
      operation: 'create',
      req: makeReq(payload),
    });
    // Dejar correr el microtask fire-and-forget de la recalc
    await new Promise((r) => setImmediate(r));
    expect(productosModel.updateOne).toHaveBeenCalledWith(
      { _id: 'combo1' },
      expect.objectContaining({ $set: expect.objectContaining({ stockMain: 5, quantity: 7 }) })
    );
  });
});

describe('InventoryMovements — salida FEFO por lotes', () => {
  it('reparte la cantidad entre lotes disponibles (allocations)', async () => {
    const { payload, lotsModel } = makePayloadWithModels({
      productBefore: { quantity: 10, stockMain: 10, kardexSequence: 0 },
      availableLots: [
        { _id: 'l1', quantity: 2, lotNumber: 'L1' },
        { _id: 'l2', quantity: 5, lotNumber: 'L2' },
      ],
    });
    const data: any = { type: 'out', quantity: 3, product: 'p1', concept: 'order', warehouse: 'MAIN' };
    const out = await beforeChange({ data, operation: 'create', req: makeReq(payload) });
    expect(out.lotDetails).toHaveLength(2);
    expect(out.lotDetails[0]).toMatchObject({ lot: 'l1', quantity: 2 });
    expect(out.lotDetails[1]).toMatchObject({ lot: 'l2', quantity: 1 });
    expect(out.lot).toBe('l1'); // referencia principal
    expect(lotsModel.updateOne).toHaveBeenCalledTimes(2);
  });

  it('FEFO con lotes insuficientes crea lote INICIAL de fallback', async () => {
    const { payload, lotsModel } = makePayloadWithModels({
      productBefore: { quantity: 10, stockMain: 10, kardexSequence: 0 },
      availableLots: [{ _id: 'l1', quantity: 2, lotNumber: 'L1' }],
    });
    // findOne (búsqueda de fallback) sin resultados -> fuerza create del lote INICIAL
    lotsModel.findOne.mockReturnValue(chain(null));
    const data: any = { type: 'out', quantity: 5, product: 'p1', concept: 'order', warehouse: 'MAIN' };
    const out = await beforeChange({ data, operation: 'create', req: makeReq(payload) });
    expect(lotsModel.create).toHaveBeenCalled();
    // 2 de L1 + 3 de fallback INICIAL
    expect(out.lotDetails).toHaveLength(2);
    expect(out.lotDetails[1]).toMatchObject({ lotNumber: 'INICIAL', quantity: 3 });
  });

  it('salida con lote específico descuenta solo ese lote (con guard atómico)', async () => {
    const { payload, lotsModel } = makePayloadWithModels({
      productBefore: { quantity: 10, stockMain: 10, kardexSequence: 0 },
    });
    const data: any = { type: 'out', quantity: 2, product: 'p1', concept: 'order', warehouse: 'MAIN', lot: 'lotFijo' };
    await beforeChange({ data, operation: 'create', req: makeReq(payload) });
    expect(lotsModel.updateOne).toHaveBeenCalledWith(
      { _id: 'lotFijo', quantity: { $gte: 2 } },
      { $inc: { quantity: -2 } }
    );
    expect(lotsModel.updateOne).toHaveBeenCalledTimes(1);
  });
});

describe('InventoryMovements — reversión / anulación', () => {
  it('revierte lotes del movimiento de salida original', async () => {
    const { payload, lotsModel } = makePayloadWithModels({
      productBefore: { quantity: 5, stockMain: 5, kardexSequence: 1 },
      originalMove: { quantity: 2, lotDetails: [{ lot: 'l1', lotNumber: 'L1', quantity: 2 }] },
    });
    const data: any = {
      type: 'in',
      quantity: 2,
      product: 'p1',
      concept: 'cancellation',
      warehouse: 'MAIN',
      referenceDocument: 'Anulación Orden: ORD-1',
    };
    const out = await beforeChange({ data, operation: 'create', req: makeReq(payload) });
    expect(lotsModel.updateOne).toHaveBeenCalledWith({ _id: 'l1' }, { $inc: { quantity: 2 } });
    expect(out.lotDetails[0]).toMatchObject({ lot: 'l1', quantity: 2 });
    expect(out.lot).toBe('l1');
  });

  it('reversión sin origen usa lote INICIAL como fallback', async () => {
    const { payload, lotsModel } = makePayloadWithModels({
      productBefore: { quantity: 5, stockMain: 5, kardexSequence: 1 },
      originalMove: null,
    });
    lotsModel.findOneAndUpdate.mockResolvedValue({ _id: 'inicial1' });
    const data: any = {
      type: 'in',
      quantity: 1,
      product: 'p1',
      concept: 'reversion',
      warehouse: 'MAIN',
      referenceDocument: 'Reversión: X',
    };
    const out = await beforeChange({ data, operation: 'create', req: makeReq(payload) });
    expect(out.lot).toBe('inicial1');
  });
});

describe('InventoryMovements — integridad (regresión auditoría inventario)', () => {
  it('valida notas obligatorias ANTES de mutar el producto (sin estado parcial)', async () => {
    const { payload, productosModel } = makePayloadWithModels({
      productBefore: { quantity: 10, stockMain: 10, kardexSequence: 0 },
    });
    await expect(
      beforeChange({
        data: { type: 'in', quantity: 1, product: 'p1', concept: 'manual_adjustment', warehouse: 'MAIN' },
        operation: 'create',
        req: makeReq(payload),
      })
    ).rejects.toThrow('justificación');
    // El bug: la validación corría después del $inc; el producto quedaba mutado sin movimiento.
    expect(productosModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('regex de reversión anclado: ORD-1 no matchea ORD-10', async () => {
    const { payload, movementsModel } = makePayloadWithModels({
      productBefore: { quantity: 5, stockMain: 5, kardexSequence: 1 },
      originalMove: { quantity: 2, lotDetails: [{ lot: 'l1', lotNumber: 'L1', quantity: 2 }] },
    });
    await beforeChange({
      data: { type: 'in', quantity: 2, product: 'p1', concept: 'cancellation', warehouse: 'MAIN', referenceDocument: 'Anulación Orden: ORD-1' },
      operation: 'create',
      req: makeReq(payload),
    });
    const q = movementsModel.findOne.mock.calls[0][0];
    const rx = new RegExp(q.referenceDocument.$regex, 'i');
    expect(rx.test('Orden: ORD-1')).toBe(true);
    expect(rx.test('Orden: ORD-10')).toBe(false); // el bug: sin anclar, ORD-1 matcheaba ORD-10/100
    expect(rx.test('Orden: ORD-100')).toBe(false);
  });

  it('regex de reversión escapa metacaracteres del identificador', async () => {
    const { payload, movementsModel } = makePayloadWithModels({
      productBefore: { quantity: 5, stockMain: 5, kardexSequence: 1 },
      originalMove: { quantity: 1, lotDetails: [{ lot: 'l1', lotNumber: 'L1', quantity: 1 }] },
    });
    await beforeChange({
      data: { type: 'in', quantity: 1, product: 'p1', concept: 'cancellation', warehouse: 'MAIN', referenceDocument: 'Anulación Orden: ORD(1)' },
      operation: 'create',
      req: makeReq(payload),
    });
    const q = movementsModel.findOne.mock.calls[0][0];
    const rx = new RegExp(q.referenceDocument.$regex, 'i');
    expect(rx.test('Orden: ORD(1)')).toBe(true);
  });

  it('FEFO anti-race: descuento de lote lleva guard $gte y si pierde la carrera cae al fallback', async () => {
    const { payload, lotsModel } = makePayloadWithModels({
      productBefore: { quantity: 10, stockMain: 10, kardexSequence: 0 },
      availableLots: [{ _id: 'l1', quantity: 2, lotNumber: 'L1' }],
    });
    // Otro proceso consumió l1 entre el find y el updateOne → modifiedCount 0
    lotsModel.updateOne.mockResolvedValueOnce({ modifiedCount: 0 });
    lotsModel.findOne.mockReturnValue(chain(null)); // fuerza create del INICIAL
    const data: any = { type: 'out', quantity: 2, product: 'p1', concept: 'order', warehouse: 'MAIN' };
    const out = await beforeChange({ data, operation: 'create', req: makeReq(payload) });

    // El descuento del lote debe llevar guard atómico
    expect(lotsModel.updateOne.mock.calls[0][0]).toMatchObject({ _id: 'l1', quantity: { $gte: 2 } });
    // El lote perdido NO entra en allocations; todo el restante cae al fallback INICIAL
    expect(out.lotDetails).toHaveLength(1);
    expect(out.lotDetails[0]).toMatchObject({ lotNumber: 'INICIAL', quantity: 2 });
    expect(lotsModel.create).toHaveBeenCalled();
  });

  it('salida a lote específico con guard: si pierde la carrera cae a la cascada FEFO', async () => {
    const { payload, lotsModel } = makePayloadWithModels({
      productBefore: { quantity: 10, stockMain: 10, kardexSequence: 0 },
      availableLots: [{ _id: 'l1', quantity: 5, lotNumber: 'L1' }],
    });
    // El lote específico ya no tiene saldo (carrera) → modifiedCount 0
    lotsModel.updateOne.mockResolvedValueOnce({ modifiedCount: 0 });
    const data: any = { type: 'out', quantity: 2, product: 'p1', concept: 'order', warehouse: 'MAIN', lot: 'lotFijo' };
    const out = await beforeChange({ data, operation: 'create', req: makeReq(payload) });

    expect(lotsModel.updateOne.mock.calls[0][0]).toMatchObject({ _id: 'lotFijo', quantity: { $gte: 2 } });
    // Cae a la cascada y consume de l1
    expect(out.lotDetails).toHaveLength(1);
    expect(out.lotDetails[0]).toMatchObject({ lot: 'l1', quantity: 2 });
  });

  it('entrada SIN lote (cargo/balance) va al lote INICIAL — mantiene bucket==lotes', async () => {
    for (const concept of ['increase_adjustment', 'initial_balance', 'purchase']) {
      const { payload, lotsModel } = makePayloadWithModels({
        productBefore: { quantity: 0, stockMain: 0, kardexSequence: 0 },
      });
      const data: any = { type: 'in', quantity: 40, product: 'p1', concept, warehouse: 'MAIN', notes: 'motivo' };
      const out = await beforeChange({ data, operation: 'create', req: makeReq(payload) });
      // El bug: la entrada sin lote subía el bucket pero no creaba lote → luego FEFO negativo.
      expect(lotsModel.findOneAndUpdate).toHaveBeenCalledWith(
        { product: 'p1', lotNumber: 'INICIAL', warehouse: 'MAIN' },
        expect.objectContaining({ $inc: { quantity: 40 } }),
        expect.anything()
      );
      expect(out.lot).toBe('lotX');
    }
  });

  it('entrada CON lote no toca el lote INICIAL', async () => {
    const { payload, lotsModel } = makePayloadWithModels({
      productBefore: { quantity: 0, stockMain: 0, kardexSequence: 0 },
    });
    const data: any = { type: 'in', quantity: 5, product: 'p1', concept: 'reception', warehouse: 'RECEPTION', lotNumber: 'L-9' };
    await beforeChange({ data, operation: 'create', req: makeReq(payload) });
    const calls = lotsModel.findOneAndUpdate.mock.calls;
    expect(calls.every((c: any) => c[0].lotNumber !== 'INICIAL')).toBe(true);
  });

  it('conceptos de ajuste OUT (shrinkage/consumo/manual) consumen lotes vía FEFO', async () => {
    for (const concept of ['shrinkage', 'internal_consumption', 'manual_adjustment']) {
      const { payload, lotsModel } = makePayloadWithModels({
        productBefore: { quantity: 10, stockMain: 10, kardexSequence: 0 },
        availableLots: [{ _id: 'l1', quantity: 10, lotNumber: 'L1' }],
      });
      const data: any = { type: 'out', quantity: 3, product: 'p1', concept, warehouse: 'MAIN', notes: 'motivo' };
      const out = await beforeChange({ data, operation: 'create', req: makeReq(payload) });
      // El bug: estos conceptos descontaban el producto pero jamás tocaban lotes (divergencia sistémica)
      expect(lotsModel.updateOne).toHaveBeenCalled();
      expect(out.lotDetails).toHaveLength(1);
      expect(out.lotDetails[0]).toMatchObject({ lot: 'l1', quantity: 3 });
    }
  });
});

describe('InventoryMovements — notas obligatorias en ajustes', () => {
  it('exige notas para ajustes manuales', async () => {
    const { payload } = makePayloadWithModels({
      productBefore: { quantity: 10, stockMain: 10, kardexSequence: 0 },
    });
    await expect(
      beforeChange({
        data: { type: 'in', quantity: 1, product: 'p1', concept: 'manual_adjustment', warehouse: 'MAIN' },
        operation: 'create',
        req: makeReq(payload),
      })
    ).rejects.toThrow('justificación');
  });

  it('acepta ajuste manual con notas', async () => {
    const { payload } = makePayloadWithModels({
      productBefore: { quantity: 10, stockMain: 10, kardexSequence: 0 },
    });
    const out = await beforeChange({
      data: { type: 'in', quantity: 1, product: 'p1', concept: 'manual_adjustment', warehouse: 'MAIN', notes: 'motivo' },
      operation: 'create',
      req: makeReq(payload),
    });
    expect(out.sequenceNumber).toBe(1);
  });
});
