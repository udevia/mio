import Receptions from '../Receptions';
import { makeMockPayload, makeReq, getHook, findField } from '../../__tests__/helpers';

describe('Receptions beforeChange — validaciones', () => {
  const beforeChange = getHook(Receptions, 'beforeChange');

  const run = (data: any, extra: any = {}) =>
    beforeChange({ data, req: makeReq(extra.payload || makeMockPayload()), operation: extra.operation || 'create', originalDoc: extra.originalDoc });

  it('bloquea modificar ítems de recepción completada (idempotencia F2-02)', async () => {
    await expect(
      run(
        { status: 'completed', items: [{ product: 'p1', quantityReceived: 9 }] },
        { operation: 'update', originalDoc: { status: 'completed', items: [{ product: 'p1', quantityReceived: 5 }] } }
      )
    ).rejects.toThrow('recepción que ya está Completada');
  });

  it('permite guardar recepción completada sin cambios en ítems', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ allowDecimals: true }) });
    const items = [{ product: 'p1', quantityReceived: 5, price: 2 }];
    await expect(
      run(
        { status: 'completed', items },
        { operation: 'update', payload, originalDoc: { status: 'completed', items: [{ product: 'p1', quantityReceived: 5 }] } }
      )
    ).resolves.toBeDefined();
  });

  it('rechaza cantidad recibida <= 0 (F2-03)', async () => {
    await expect(run({ items: [{ product: 'p1', quantityReceived: 0, price: 2 }] })).rejects.toThrow('cantidad recibida debe ser mayor a 0');
  });

  it('rechaza precio <= 0 (F2-05)', async () => {
    await expect(run({ items: [{ product: 'p1', quantityReceived: 1, price: 0 }] })).rejects.toThrow('costo/precio de la factura debe ser mayor a 0');
  });

  it('rechaza decimales si el producto no los permite (F2-04)', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ allowDecimals: false, title: 'Tornillo' }) });
    await expect(
      run({ items: [{ product: 'p1', quantityReceived: 1.5, price: 2 }] }, { payload })
    ).rejects.toThrow('no permite cantidades con decimales');
  });

  it('rechaza producto que no pertenece a la OC (F2-06)', async () => {
    const payload = makeMockPayload({
      findByID: jest.fn().mockImplementation(({ collection }: any) =>
        collection === 'productos'
          ? Promise.resolve({ allowDecimals: true })
          : Promise.resolve({ items: [{ product: 'otro' }] })
      ),
    });
    await expect(
      run({ items: [{ product: 'p1', quantityReceived: 1, price: 2, sourcePurchaseOrder: 'oc1' }] }, { payload })
    ).rejects.toThrow('no pertenece a la Orden de Compra');
  });

  it('rechaza OC inexistente', async () => {
    const payload = makeMockPayload({
      findByID: jest.fn().mockImplementation(({ collection }: any) =>
        collection === 'productos' ? Promise.resolve({ allowDecimals: true }) : Promise.resolve(null)
      ),
    });
    await expect(
      run({ items: [{ product: 'p1', quantityReceived: 1, price: 2, sourcePurchaseOrder: 'oc1' }] }, { payload })
    ).rejects.toThrow('no encontrada');
  });

  it('rechaza recibir más de lo pedido al completar (F2-01)', async () => {
    const payload = makeMockPayload({
      findByID: jest.fn().mockImplementation(({ collection }: any) =>
        collection === 'productos'
          ? Promise.resolve({ allowDecimals: true })
          : Promise.resolve({ items: [{ product: 'p1', quantity: 10, receivedQuantity: 8 }] })
      ),
    });
    await expect(
      run(
        { status: 'completed', items: [{ product: 'p1', quantityReceived: 5, price: 2, sourcePurchaseOrder: 'oc1' }] },
        { payload, originalDoc: { status: 'draft' } }
      )
    ).rejects.toThrow('Límite de O.C. alcanzado');
  });

  it('pasa cuando la cantidad recibida cabe en la OC', async () => {
    const payload = makeMockPayload({
      findByID: jest.fn().mockImplementation(({ collection }: any) =>
        collection === 'productos'
          ? Promise.resolve({ allowDecimals: true })
          : Promise.resolve({ items: [{ product: 'p1', quantity: 10, receivedQuantity: 3 }] })
      ),
    });
    const data = { status: 'completed', items: [{ product: 'p1', quantityReceived: 5, price: 2, sourcePurchaseOrder: 'oc1' }] };
    await expect(run(data, { payload, originalDoc: { status: 'draft' } })).resolves.toBe(data);
  });
});

describe('Receptions afterChange — Kardex y descuento de OC', () => {
  const afterChange = getHook(Receptions, 'afterChange');

  it('al completar crea movimientos y actualiza la OC', async () => {
    const payload = makeMockPayload({
      findByID: jest.fn().mockResolvedValue({
        status: 'sent',
        items: [{ product: 'p1', quantity: 10, receivedQuantity: 0 }],
      }),
    });
    await afterChange({
      doc: {
        status: 'completed',
        receptionNumber: 'R-1',
        items: [{ product: 'p1', quantityReceived: 4, sourcePurchaseOrder: 'oc1' }],
      },
      previousDoc: { status: 'draft' },
      req: makeReq(payload),
    });
    expect(payload.create).toHaveBeenCalledWith(expect.objectContaining({ collection: 'inventory-movements' }));
    expect(payload.update).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'purchase-orders', id: 'oc1' })
    );
    const upd = payload.update.mock.calls[0][0];
    expect(upd.data.items[0].receivedQuantity).toBe(4);
    expect(upd.data.items[0].pendingQuantity).toBe(6);
    expect(upd.data.status).toBe('partial');
  });

  it('marca la OC como completed cuando no queda pendiente', async () => {
    const payload = makeMockPayload({
      findByID: jest.fn().mockResolvedValue({
        status: 'sent',
        items: [{ product: 'p1', quantity: 10, receivedQuantity: 6 }],
      }),
    });
    await afterChange({
      doc: { status: 'completed', receptionNumber: 'R-2', items: [{ product: 'p1', quantityReceived: 4, sourcePurchaseOrder: 'oc1' }] },
      previousDoc: { status: 'draft' },
      req: makeReq(payload),
    });
    expect(payload.update.mock.calls[0][0].data.status).toBe('completed');
  });

  it('no hace nada si no pasa a completed', async () => {
    const payload = makeMockPayload();
    await afterChange({
      doc: { status: 'draft', items: [{ product: 'p1', quantityReceived: 4 }] },
      previousDoc: { status: 'draft' },
      req: makeReq(payload),
    });
    expect(payload.create).not.toHaveBeenCalled();
  });
});

describe('Receptions field purchaseOrder.filterOptions', () => {
  it('excluye las OC completadas', () => {
    const f = findField(Receptions, 'purchaseOrder');
    expect(f.filterOptions()).toEqual({ status: { not_equals: 'completed' } });
  });
});
