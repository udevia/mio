import Purchases from '../Purchases';
import { makeMockPayload, makeReq, getHook, findField } from '../../__tests__/helpers';

const collectionsMock = () => ({
  productos: { Model: { updateOne: jest.fn().mockResolvedValue({}) } },
  compras: { Model: { updateOne: jest.fn().mockResolvedValue({}) } },
});

describe('Purchases access', () => {
  const a = Purchases.access as any;
  const SA = { collection: 'admins', role: { isSuperAdmin: true } };
  it('read/create/update requieren permiso; delete solo admins', async () => {
    expect(await a.read({ req: { user: SA } })).toBe(true);
    expect(await a.read({ req: { user: null } })).toBe(false);
    expect(await a.delete({ req: { user: SA } })).toBe(true);
    expect(await a.delete({ req: { user: { collection: 'users' } } })).toBe(false);
  });
});

describe('Purchases beforeChange — idempotencia F3-01', () => {
  const beforeChange = getHook(Purchases, 'beforeChange');

  it('bloquea reimportar una recepción ya facturada (completed)', async () => {
    const payload = makeMockPayload({
      find: jest.fn().mockResolvedValue({ docs: [{ id: 'otra-compra' }] }),
    });
    await expect(
      beforeChange({
        data: { receptionSource: 'rc1', items: [] },
        originalDoc: undefined,
        req: makeReq(payload),
        operation: 'create',
      })
    ).rejects.toThrow('ya fue importada');
  });

  it('permite re-guardar la misma compra (mismo id)', async () => {
    const payload = makeMockPayload({
      find: jest.fn().mockResolvedValue({ docs: [{ id: 'compra-1' }] }),
      findByID: jest.fn().mockResolvedValue({ items: [] }),
    });
    const data: any = { receptionSource: 'rc1', items: [{ product: 'p1', quantity: 2, unitCost: 5, tasaIva: '16' }] };
    await expect(
      beforeChange({ data, originalDoc: { id: 'compra-1', status: 'draft' }, req: makeReq(payload), operation: 'update' })
    ).resolves.toBe(data);
  });

  it('precarga ítems desde la recepción cuando vienen vacíos', async () => {
    const payload = makeMockPayload({
      find: jest.fn().mockResolvedValue({ docs: [] }),
      findByID: jest.fn().mockResolvedValue({ items: [{ product: 'p1', quantityReceived: 3, price: 7 }] }),
    });
    const data: any = { receptionSource: 'rc1', items: [] };
    await beforeChange({ data, req: makeReq(payload), operation: 'create' });
    expect(data.items).toHaveLength(1);
    expect(data.items[0]).toMatchObject({ product: 'p1', quantity: 3, unitCost: 7 });
  });

  it('calcula desglose fiscal (exento vs gravable)', async () => {
    const payload = makeMockPayload();
    const data: any = {
      items: [
        { product: 'p1', quantity: 2, unitCost: 10, tasaIva: '16' },
        { product: 'p2', quantity: 1, unitCost: 50, tasaIva: '0' },
      ],
    };
    await beforeChange({ data, req: makeReq(payload), operation: 'create' });
    expect(data.baseImponible).toBe(20);
    expect(data.taxAmount).toBe(3.2);
    expect(data.totalExento).toBe(50);
    expect(data.totalAmount).toBe(73.2);
  });
});

describe('Purchases beforeChange — precheck stock RECEPTION', () => {
  const beforeChange = getHook(Purchases, 'beforeChange');

  it('rechaza completar si RECEPCIÓN no tiene stock suficiente', async () => {
    const payload = makeMockPayload({
      find: jest.fn().mockResolvedValue({ docs: [] }),
      findByID: jest.fn().mockResolvedValue({ stockReception: 1, title: 'Item' }),
    });
    await expect(
      beforeChange({
        data: { receptionSource: 'rc1', status: 'completed', items: [{ product: 'p1', quantity: 5, unitCost: 2, tasaIva: '16' }] },
        originalDoc: { status: 'draft' },
        req: makeReq(payload),
        operation: 'update',
      })
    ).rejects.toThrow('Stock insuficiente en RECEPCIÓN');
  });

  it('pasa cuando RECEPCIÓN tiene stock suficiente', async () => {
    const payload = makeMockPayload({
      find: jest.fn().mockResolvedValue({ docs: [] }),
      findByID: jest.fn().mockResolvedValue({ stockReception: 100 }),
    });
    const data: any = { receptionSource: 'rc1', status: 'completed', items: [{ product: 'p1', quantity: 5, unitCost: 2, tasaIva: '16' }] };
    await expect(
      beforeChange({ data, originalDoc: { status: 'draft' }, req: makeReq(payload), operation: 'update' })
    ).resolves.toBe(data);
  });
});

describe('Purchases afterChange — Kardex, CxP y rollback', () => {
  const afterChange = getHook(Purchases, 'afterChange');

  it('genera movimientos y crea CxP al completar (sin recepción)', async () => {
    const payload = makeMockPayload({ collections: collectionsMock() });
    await afterChange({
      doc: {
        id: 'c1',
        status: 'completed',
        invoiceNumber: 'F-1',
        supplier: 's1',
        paymentCondition: 'credito',
        totalAmount: 100,
        items: [{ product: 'p1', quantity: 2, unitCost: 5 }],
      },
      previousDoc: { status: 'draft' },
      operation: 'update',
      req: makeReq(payload),
    });
    expect(payload.create).toHaveBeenCalledWith(expect.objectContaining({ collection: 'inventory-movements' }));
    expect(payload.create).toHaveBeenCalledWith(expect.objectContaining({ collection: 'cxp' }));
    expect(payload.update).toHaveBeenCalledWith(expect.objectContaining({ collection: 'compras', data: { cxpIndexed: true } }));
    expect((payload.collections as any).productos.Model.updateOne).toHaveBeenCalled();
  });

  it('registra pago automático cuando es de contado', async () => {
    const payload = makeMockPayload({ collections: collectionsMock() });
    await afterChange({
      doc: {
        id: 'c1',
        status: 'completed',
        invoiceNumber: 'F-3',
        supplier: 's1',
        paymentCondition: 'contado',
        paymentDetails: { method: 'cash', currency: 'USD', amount: 100 },
        totalAmount: 100,
        items: [{ product: 'p1', quantity: 2, unitCost: 5 }],
      },
      previousDoc: { status: 'draft' },
      operation: 'update',
      req: makeReq(payload),
    });
    expect(payload.create).toHaveBeenCalledWith(expect.objectContaining({ collection: 'pagos-compras' }));
  });

  it('replay de compensaciones cuando falla la CxP tras aplicar stock', async () => {
    const cols = collectionsMock();
    const payload = makeMockPayload({
      // Movimientos de inventario OK; la creación de CxP falla -> se compensan los movimientos
      create: jest.fn().mockImplementation(({ collection }: any) =>
        collection === 'cxp' ? Promise.reject(new Error('cxp fail')) : Promise.resolve({ id: 'm' })
      ),
      collections: cols,
    });
    await expect(
      afterChange({
        doc: {
          id: 'c1',
          status: 'completed',
          invoiceNumber: 'F-4',
          supplier: 's1',
          receptionSource: 'rc1',
          totalAmount: 50,
          items: [{ product: 'p1', quantity: 2, unitCost: 5 }],
        },
        previousDoc: { status: 'draft' },
        operation: 'update',
        req: makeReq(payload),
      })
    ).rejects.toThrow();
    // Se intentaron reversar los movimientos aplicados (RECEPTION out + MAIN in)
    const notes = payload.create.mock.calls.map((c: any) => c[0].data.notes).filter(Boolean);
    expect(notes.some((n: string) => /Reverso/.test(n))).toBe(true);
    expect((cols as any).compras.Model.updateOne).toHaveBeenCalled();
  });

  it('no hace nada si la compra no pasa a completed', async () => {
    const payload = makeMockPayload({ collections: collectionsMock() });
    await afterChange({
      doc: { status: 'draft', items: [{ product: 'p1', quantity: 1, unitCost: 1 }] },
      previousDoc: { status: 'draft' },
      operation: 'update',
      req: makeReq(payload),
    });
    expect(payload.create).not.toHaveBeenCalled();
  });

  it('revierte la compra a draft si falla la generación de Kardex (rollback compensatorio)', async () => {
    const cols = collectionsMock();
    const payload = makeMockPayload({
      create: jest.fn().mockRejectedValue(new Error('mongo caido')),
      collections: cols,
    });
    await expect(
      afterChange({
        doc: {
          id: 'c1',
          status: 'completed',
          invoiceNumber: 'F-2',
          supplier: 's1',
          totalAmount: 50,
          items: [{ product: 'p1', quantity: 2, unitCost: 5 }],
        },
        previousDoc: { status: 'draft' },
        operation: 'update',
        req: makeReq(payload),
      })
    ).rejects.toThrow();
    expect((cols as any).compras.Model.updateOne).toHaveBeenCalledWith(
      { _id: 'c1' },
      { $set: { status: 'draft', cxpIndexed: false } }
    );
  });
});

describe('Purchases campo items — validate', () => {
  const validate = findField(Purchases, 'items').validate;

  it('acepta undefined/no-array', () => {
    expect(validate(undefined)).toBe(true);
  });
  it('rechaza cantidad <= 0', () => {
    expect(validate([{ quantity: 0, unitCost: 5 }])).toMatch(/cantidad comprada/);
  });
  it('rechaza costo <= 0', () => {
    expect(validate([{ quantity: 1, unitCost: 0 }])).toMatch(/costo unitario/);
  });
  it('rechaza margen < -100', () => {
    expect(validate([{ quantity: 1, unitCost: 5, newProfitMargin: -150 }])).toMatch(/margen de ganancia/);
  });
  it('rechaza precio de venta menor al costo', () => {
    expect(validate([{ quantity: 1, unitCost: 10, newPrice: 5 }])).toMatch(/precio de venta/);
  });
  it('acepta ítems válidos', () => {
    expect(validate([{ quantity: 1, unitCost: 10, newPrice: 15 }])).toBe(true);
  });
});

describe('Purchases campo items — beforeChange (sync precio/utilidad)', () => {
  const hook = findField(Purchases, 'items').hooks.beforeChange[0];

  it('completa currentPrice/currentProfitMargin desde el producto', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ price: 20, profitMargin: 25 }) });
    const out = await hook({ value: [{ product: 'p1', unitCost: 10 }], req: makeReq(payload) });
    expect(out[0].currentPrice).toBe(20);
    expect(out[0].currentProfitMargin).toBe(25);
    expect(out[0].newProfitMargin).toBe(25);
  });

  it('deriva newPrice desde el margen', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ price: 20, profitMargin: 0 }) });
    const out = await hook({ value: [{ product: 'p1', unitCost: 10, newProfitMargin: 50, currentPrice: 20, currentProfitMargin: 5 }], req: makeReq(payload) });
    expect(out[0].newPrice).toBe(15);
  });

  it('deja pasar value no-array', async () => {
    expect(await hook({ value: null, req: makeReq(makeMockPayload()) })).toBeNull();
  });
});
