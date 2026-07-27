/**
 * Tests dirigidos a ramas de lógica sin cubrir: catches de logging, ramas
 * condicionales específicas y hooks de nivel colección que requieren mocks.
 */
import Products from '../Products';
import Purchases from '../Purchases';
import InventoryMovements from '../InventoryMovements';
import PurchaseOrders from '../PurchaseOrders';
import Supervisores from '../Supervisores';
import Users from '../Users';
import payload from 'payload';
import { makeMockPayload, makeReq, getHook } from '../../__tests__/helpers';

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

// ─────────────────────────────────────────────────────────────────────────────
describe('Products — catches de logging', () => {
  const [assignDefaultImage, syncTaxRate, syncComboStock] = Products.hooks!.beforeChange as any[];
  const afterRead = getHook(Products, 'afterRead');

  it('syncTaxRate: findByID lanza -> catch (no rompe)', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockRejectedValue(new Error('x')) });
    const data = await syncTaxRate({ data: { taxCategory: 't1' }, req: makeReq(payload) });
    expect(data.tax).toBeUndefined();
  });

  it('calculateComboStock: findByID lanza -> catch', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockRejectedValue(new Error('x')) });
    const doc = await afterRead({
      doc: { isCombo: true, price: 10, comboProducts: [{ product: 'c1', quantity: 1 }] },
      req: makeReq(payload, { headers: {} }),
    });
    expect(doc).toBeDefined();
  });

  it('syncComboStockBeforeChange: findByID lanza -> catch', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockRejectedValue(new Error('x')) });
    const data = await syncComboStock({
      data: { isCombo: true, price: 10, comboProducts: [{ product: 'c1', quantity: 1 }] },
      req: makeReq(payload),
    });
    expect(data).toBeDefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('Products — combo con item sin producto (continue)', () => {
  const [, , syncComboStock] = Products.hooks!.beforeChange as any[];
  const afterRead = getHook(Products, 'afterRead');

  it('syncComboStockBeforeChange: item sin product hace continue', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ stockMain: 4, lastPurchaseCost: 1 }) });
    const data = await syncComboStock({
      data: { isCombo: true, price: 10, comboProducts: [{ product: null, quantity: 1 }, { product: 'c1', quantity: 1 }] },
      req: makeReq(payload),
    });
    expect(data.stockMain).toBe(4);
  });

  it('calculateComboStock: item sin product hace continue', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ stockMain: 6, lastPurchaseCost: 1 }) });
    const doc = await afterRead({
      doc: { isCombo: true, price: 10, comboProducts: [{ product: null, quantity: 1 }, { product: 'c1', quantity: 1 }] },
      req: makeReq(payload, { headers: {} }),
    });
    expect(doc.stockMain).toBe(6);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('Purchases — ramas restantes', () => {
  const beforeChange = getHook(Purchases, 'beforeChange');
  const afterChange = getHook(Purchases, 'afterChange');
  const itemsHook = (Purchases.fields.find((f: any) => f.name === 'items') as any).hooks.beforeChange[0];
  const cols = () => ({
    productos: { Model: { updateOne: jest.fn().mockResolvedValue({}) } },
    compras: { Model: { updateOne: jest.fn().mockResolvedValue({}) } },
  });

  it('beforeChange: catch al importar desde recepción (findByID lanza)', async () => {
    const payload = makeMockPayload({
      find: jest.fn().mockResolvedValue({ docs: [] }),
      findByID: jest.fn().mockRejectedValue(new Error('rc fail')),
    });
    const data: any = { receptionSource: 'rc1', items: [] };
    await expect(beforeChange({ data, req: makeReq(payload), operation: 'create' })).resolves.toBe(data);
  });

  it('afterChange: actualiza price/profitMargin y adjunta imágenes de factura y pago', async () => {
    const payload = makeMockPayload({ collections: cols() });
    await afterChange({
      doc: {
        id: 'c1', status: 'completed', invoiceNumber: 'F-10', supplier: { id: 's1' },
        paymentCondition: 'contado', totalAmount: 100,
        paymentDetails: { method: 'cash', currency: 'USD', amount: 100, paymentImages: [{ image: { id: 'img1' } }, { image: 'img2' }] },
        invoiceImages: [{ image: { id: 'inv1' } }, { image: 'inv2' }],
        items: [{ product: { id: 'p1' }, quantity: 2, unitCost: 5, newPrice: 20, newProfitMargin: 30 }],
      },
      previousDoc: { status: 'draft' },
      operation: 'update',
      req: makeReq(payload),
    });
    const cxpCall = payload.create.mock.calls.find((c: any) => c[0].collection === 'cxp');
    expect(cxpCall[0].data.attachments).toEqual([{ image: 'inv1' }, { image: 'inv2' }]);
    const pagoCall = payload.create.mock.calls.find((c: any) => c[0].collection === 'pagos-compras');
    expect(pagoCall[0].data.paymentScreenshots).toEqual([{ image: 'img1' }, { image: 'img2' }]);
  });

  it('afterChange: catch de compensación también falla (best-effort) y revert falla', async () => {
    const colsBroken = {
      productos: { Model: { updateOne: jest.fn().mockResolvedValue({}) } },
      compras: { Model: { updateOne: jest.fn().mockRejectedValue(new Error('revert fail')) } },
    };
    const payload = makeMockPayload({
      // La 1ª creación (movimiento) OK para tener compensaciones; CxP falla; y las
      // compensaciones también fallan -> se recorre el catch interno de compensación.
      create: jest.fn()
        .mockResolvedValueOnce({ id: 'm1' }) // movimiento MAIN in
        .mockRejectedValue(new Error('todo falla')), // cxp y compensaciones
      collections: colsBroken,
    });
    await expect(
      afterChange({
        doc: { id: 'c1', status: 'completed', invoiceNumber: 'F-9', supplier: 's1', totalAmount: 50, items: [{ product: 'p1', quantity: 2, unitCost: 5 }] },
        previousDoc: { status: 'draft' },
        operation: 'update',
        req: makeReq(payload),
      })
    ).rejects.toThrow();
    expect(colsBroken.compras.Model.updateOne).toHaveBeenCalled();
  });

  it('items hook: deriva newProfitMargin desde newPrice (rama else-if)', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ price: 20, profitMargin: 5 }) });
    const out = await itemsHook({
      value: [{ product: 'p1', unitCost: 10, newPrice: 15, currentPrice: 20, currentProfitMargin: 5 }],
      req: makeReq(payload),
    });
    expect(out[0].newProfitMargin).toBe(50); // (15/10 - 1) * 100
  });

  it('items hook: item sin product hace return item (sin tocar)', async () => {
    const payload = makeMockPayload();
    const out = await itemsHook({ value: [{ quantity: 1 }], req: makeReq(payload) });
    expect(out[0]).toEqual({ quantity: 1 });
    expect(payload.findByID).not.toHaveBeenCalled();
  });

  it('beforeChange precheck: item con qty válida pero sin product hace continue (pid)', async () => {
    const payload = makeMockPayload({ find: jest.fn().mockResolvedValue({ docs: [] }) });
    const data: any = {
      receptionSource: 'rc1', status: 'completed',
      items: [{ product: undefined, quantity: 5, unitCost: 2, tasaIva: '16' }],
    };
    await expect(
      beforeChange({ data, originalDoc: { status: 'draft' }, req: makeReq(payload), operation: 'update' })
    ).resolves.toBe(data);
    expect(payload.findByID).not.toHaveBeenCalled(); // needByProduct quedó vacío
  });

  it('afterChange: ítems inválidos (qty<=0 y sin product) hacen continue', async () => {
    const payload = makeMockPayload({ collections: cols() });
    await afterChange({
      doc: {
        id: 'c1', status: 'completed', invoiceNumber: 'F-11', supplier: 's1',
        paymentCondition: 'credito', totalAmount: 0,
        items: [{ product: 'p1', quantity: 0, unitCost: 5 }, { product: undefined, quantity: 2, unitCost: 5 }],
      },
      previousDoc: { status: 'draft' },
      operation: 'update',
      req: makeReq(payload),
    });
    // No se crearon movimientos de inventario (ambos ítems se saltaron), pero sí la CxP.
    const movs = payload.create.mock.calls.filter((c: any) => c[0].collection === 'inventory-movements');
    expect(movs).toHaveLength(0);
    expect(payload.create).toHaveBeenCalledWith(expect.objectContaining({ collection: 'cxp' }));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('InventoryMovements — ramas FEFO y corrección de redondeo', () => {
  const beforeChange = getHook(InventoryMovements, 'beforeChange');
  const chain = (result: any) => ({ sort: jest.fn().mockResolvedValue(result) });

  function models(opts: any = {}) {
    const productosModel = {
      findOneAndUpdate: jest.fn().mockResolvedValue(opts.productBefore ?? { quantity: 10, stockMain: 10, kardexSequence: 0 }),
      exists: jest.fn().mockResolvedValue(true),
      updateOne: jest.fn().mockResolvedValue({}),
      find: jest.fn().mockResolvedValue([]),
      findById: jest.fn().mockResolvedValue(null),
    };
    const lotsModel = {
      findOneAndUpdate: jest.fn().mockResolvedValue({ _id: 'lotX' }),
      updateOne: jest.fn().mockResolvedValue({}),
      find: jest.fn().mockReturnValue(chain(opts.availableLots ?? [])),
      findOne: jest.fn().mockReturnValue(chain(opts.fallbackLot ?? null)),
      create: jest.fn().mockResolvedValue({ _id: 'lotNew' }),
    };
    const payload = makeMockPayload({
      findByID: jest.fn().mockResolvedValue({ id: 'p1', title: 'P', allowDecimals: true }),
      collections: {
        productos: { Model: productosModel },
        'inventory-lots': { Model: lotsModel },
        'inventory-movements': { Model: { findOne: jest.fn().mockReturnValue(chain(null)) } },
      },
    });
    return { payload, productosModel, lotsModel };
  }

  it('recalculateCombos: productModel.find lanza -> catch (fire-and-forget)', async () => {
    const { payload, productosModel } = models({ productBefore: { quantity: 5, stockMain: 5, kardexSequence: 0 } });
    productosModel.find.mockRejectedValue(new Error('combo fail'));
    await beforeChange({ data: { type: 'in', quantity: 1, product: 'p1', concept: 'purchase' }, operation: 'create', req: makeReq(payload) });
    await new Promise((r) => setImmediate(r));
    expect(productosModel.find).toHaveBeenCalled();
  });

  it('FEFO fallback: usa lote INICIAL existente (rama initialCandidate/else)', async () => {
    const { payload, lotsModel } = models({
      productBefore: { quantity: 10, stockMain: 10, kardexSequence: 0 },
      availableLots: [{ _id: 'l1', quantity: 2, lotNumber: 'L1' }],
      fallbackLot: { _id: 'lFallback' },
    });
    // findOne se llama dos veces: 1) fallbackLot general (usa .sort()),
    // 2) initialCandidate INICIAL (await directo, sin .sort()).
    lotsModel.findOne
      .mockReturnValueOnce(chain({ _id: 'lFallback' }))       // existe algún lote (.sort())
      .mockResolvedValueOnce({ _id: 'lInicial' });            // existe INICIAL (await directo)
    const data: any = { type: 'out', quantity: 5, product: 'p1', concept: 'order', warehouse: 'MAIN' };
    const out = await beforeChange({ data, operation: 'create', req: makeReq(payload) });
    expect(lotsModel.create).not.toHaveBeenCalled();
    expect(lotsModel.updateOne).toHaveBeenCalledWith({ _id: 'lInicial' }, { $inc: { quantity: -3 } });
    expect(out.lotDetails[1]).toMatchObject({ lotNumber: 'INICIAL', quantity: 3 });
  });

  it('FEFO: rompe el bucle cuando remaining llega a 0 con lotes restantes (break)', async () => {
    const { payload, lotsModel } = models({
      productBefore: { quantity: 10, stockMain: 10, kardexSequence: 0 },
      availableLots: [
        { _id: 'l1', quantity: 3, lotNumber: 'L1' },
        { _id: 'l2', quantity: 5, lotNumber: 'L2' },
      ],
    });
    const data: any = { type: 'out', quantity: 3, product: 'p1', concept: 'order', warehouse: 'MAIN' };
    const out = await beforeChange({ data, operation: 'create', req: makeReq(payload) });
    // Consume todo de L1; en la 2ª iteración remaining=0 -> break, L2 no se toca.
    expect(out.lotDetails).toHaveLength(1);
    expect(lotsModel.updateOne).toHaveBeenCalledTimes(1);
    expect(lotsModel.updateOne).toHaveBeenCalledWith({ _id: 'l1', quantity: { $gte: 3 } }, { $inc: { quantity: -3 } });
  });

  it('corrección de redondeo del maestro cuando el sum redondeado difiere', async () => {
    const { payload, productosModel } = models({
      productBefore: { quantity: 0.12345, stockMain: 0.12345, kardexSequence: 0 },
    });
    await beforeChange({
      data: { type: 'in', quantity: 0.12345, product: 'p1', concept: 'purchase' },
      operation: 'create',
      req: makeReq(payload),
    });
    // Se dispara el updateOne de corrección de quantity con el valor exacto.
    expect(productosModel.updateOne).toHaveBeenCalledWith(
      { _id: 'p1' },
      expect.objectContaining({ $set: expect.objectContaining({ quantity: expect.any(Number) }) })
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('PurchaseOrders — catches y rama else de searchTitle', () => {
  const beforeValidate = getHook(PurchaseOrders, 'beforeValidate');
  const beforeChange = getHook(PurchaseOrders, 'beforeChange');

  it('beforeValidate: supplier findByID lanza -> .catch(null) -> proveedor no existe', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockRejectedValue(new Error('boom')) });
    await expect(
      beforeValidate({ data: { poNumber: 'OC-1', supplier: 's1' }, req: makeReq(payload), operation: 'update' })
    ).rejects.toThrow('El proveedor seleccionado ya no existe');
  });

  it('beforeValidate: product findByID lanza -> .catch(null) -> producto no existe', async () => {
    const payload = makeMockPayload({
      findByID: jest.fn().mockImplementation(({ collection }: any) =>
        collection === 'proveedores' ? Promise.resolve({ id: 's1' }) : Promise.reject(new Error('boom'))
      ),
    });
    await expect(
      beforeValidate({
        data: { poNumber: 'OC-1', supplier: 's1', items: [{ product: 'p1', quantity: 2, estimatedCost: 5 }] },
        req: makeReq(payload),
        operation: 'update',
      })
    ).rejects.toThrow('ya no existe en la base de datos');
  });

  it('beforeChange: proveedor no encontrado -> searchTitle = poNumber (rama else)', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue(null) });
    const data: any = { poNumber: 'OC-2', supplier: 's1' };
    await beforeChange({ data, req: makeReq(payload), operation: 'create' });
    expect(data.searchTitle).toBe('OC-2');
  });

  it('beforeChange: findByID lanza -> catch -> searchTitle = poNumber', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockRejectedValue(new Error('x')) });
    const data: any = { poNumber: 'OC-3', supplier: 's1' };
    await beforeChange({ data, req: makeReq(payload), operation: 'create' });
    expect(data.searchTitle).toBe('OC-3');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('Supervisores — beforeChangeHook logs', () => {
  const beforeChange = getHook(Supervisores, 'beforeChange');

  it('update con password: pasa data', async () => {
    const data = await beforeChange({ data: { password: 'x', email: 'a@b.c' }, operation: 'update', req: {} as any });
    expect(data).toEqual({ password: 'x', email: 'a@b.c' });
  });

  it('create sin password: pasa data', async () => {
    const data = await beforeChange({ data: { email: 'a@b.c' }, operation: 'create', req: {} as any });
    expect(data).toEqual({ email: 'a@b.c' });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('Users afterChange — catches al crear address/invoice', () => {
  const hook = getHook(Users, 'afterChange');
  const baseDoc = { id: 'u1', email: 'x@y.com', name: 'Ana', dni: '12345678', phone: '123' };

  beforeEach(() => {
    (payload as any).sendEmail = jest.fn();
    (payload as any).find = jest.fn().mockResolvedValue({ docs: [{ registration: {} }] });
    (payload as any).update = jest.fn().mockResolvedValue({});
  });

  it('si create de address/invoice lanza, se traga el error (catches internos)', async () => {
    (payload as any).create = jest.fn().mockRejectedValue(new Error('db down'));
    await expect(
      hook({ doc: baseDoc, operation: 'create', req: { body: { address: 'Calle 1', dniType: 'V' } } as any })
    ).resolves.toBeUndefined();
    const collections = (payload as any).create.mock.calls.map((c: any[]) => c[0].collection);
    expect(collections).toContain('addresses');
    expect(collections).toContain('invoices');
  });
});
