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
    ).rejects.toThrow('ya aplicó inventario');
  });

  it('bloquea completed→draft (el toggle re-disparaba el cargo completo)', async () => {
    await expect(
      run(
        { status: 'draft' },
        { operation: 'update', originalDoc: { status: 'completed', items: [{ product: 'p1', quantityReceived: 5 }] } }
      )
    ).rejects.toThrow('no puede volver a Borrador');
  });

  it('bloquea anular un borrador y editar una recepción anulada', async () => {
    await expect(
      run({ status: 'cancelled' }, { operation: 'update', originalDoc: { status: 'draft' } })
    ).rejects.toThrow('Solo se puede anular un documento Completado');
    await expect(
      run({ notes: 'x' }, { operation: 'update', originalDoc: { status: 'cancelled' } })
    ).rejects.toThrow('Documento anulado');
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

  // Regresión: por API el vínculo con la OC llega SOLO en el `purchaseOrder` del
  // documento (la vista es la que rellena `sourcePurchaseOrder` por ítem). Sin
  // normalizar, F2-01/F2-06 y el descuento de la OC se saltaban y se podía recibir
  // ilimitadamente contra la misma orden cambiando el receptionNumber.
  describe('vínculo con la OC tomado del documento (forma de la API)', () => {
    const payloadConOC = (poDoc: any) =>
      makeMockPayload({
        findByID: jest.fn().mockImplementation(({ collection }: any) =>
          collection === 'productos' ? Promise.resolve({ allowDecimals: true }) : Promise.resolve(poDoc)
        ),
      });

    it('aplica el límite F2-01 sin sourcePurchaseOrder en el ítem', async () => {
      const payload = makeMockPayload({
        findByID: jest.fn().mockImplementation(({ collection }: any) =>
          collection === 'productos'
            ? Promise.resolve({ allowDecimals: true, title: 'Pasta' })
            : Promise.resolve({ poNumber: 'OC-2', items: [{ product: 'p1', quantity: 44, receivedQuantity: 2 }] })
        ),
      });
      await expect(
        run(
          {
            status: 'completed',
            purchaseOrder: ['oc1'],
            items: [{ product: 'p1', quantityReceived: 50, price: 1.5 }],
          },
          { payload, originalDoc: { status: 'draft' } }
        )
      ).rejects.toThrow('Límite de O.C. alcanzado en "Pasta": ya se recibieron 2 de 44 pedidas en la OC-2, quedan 42 por recibir y se intentó cargar 50 (F2-01).');
    });

    it('rellena sourcePurchaseOrder para que la OC se descuente', async () => {
      const payload = payloadConOC({ items: [{ product: 'p1', quantity: 44, receivedQuantity: 0 }] });
      const data: any = {
        status: 'completed',
        purchaseOrder: ['oc1'],
        items: [{ product: 'p1', quantityReceived: 10, price: 1.5 }],
      };
      await run(data, { payload, originalDoc: { status: 'draft' } });
      expect(data.items[0].sourcePurchaseOrder).toBe('oc1');
    });

    it('acepta el purchaseOrder como escalar y no pisa el que ya viene en el ítem', async () => {
      const payload = payloadConOC({ items: [{ product: 'p1', quantity: 44, receivedQuantity: 0 }] });
      const escalar: any = { purchaseOrder: 'oc1', items: [{ product: 'p1', quantityReceived: 1, price: 2 }] };
      await run(escalar, { payload });
      expect(escalar.items[0].sourcePurchaseOrder).toBe('oc1');

      const explicito: any = { purchaseOrder: ['oc1'], items: [{ product: 'p1', quantityReceived: 1, price: 2, sourcePurchaseOrder: 'ocX' }] };
      const payloadX = payloadConOC({ items: [{ product: 'p1', quantity: 44, receivedQuantity: 0 }] });
      await run(explicito, { payload: payloadX });
      expect(explicito.items[0].sourcePurchaseOrder).toBe('ocX');
    });

    it('rechaza un producto que no está en ninguna OC del documento, nombrandolo (F2-06)', async () => {
      const payload = makeMockPayload({
        findByID: jest.fn().mockImplementation(({ collection }: any) =>
          collection === 'productos'
            ? Promise.resolve({ allowDecimals: true, title: 'Salsa' })
            : Promise.resolve({ poNumber: 'OC-9', items: [{ product: 'otro', quantity: 5 }] })
        ),
      });
      await expect(
        run({ purchaseOrder: ['oc1'], items: [{ product: 'p1', quantityReceived: 1, price: 2 }] }, { payload })
      ).rejects.toThrow('El producto "Salsa" no pertenece a ninguna de las Órdenes de Compra del documento (OC-9)');
    });

    it('rechaza cuando el producto está en más de una OC del documento', async () => {
      const payload = makeMockPayload({
        findByID: jest.fn().mockImplementation(({ collection }: any) =>
          collection === 'productos'
            ? Promise.resolve({ allowDecimals: true })
            : Promise.resolve({ items: [{ product: 'p1', quantity: 10 }] })
        ),
      });
      await expect(
        run({ purchaseOrder: ['oc1', 'oc2'], items: [{ product: 'p1', quantityReceived: 1, price: 2 }] }, { payload })
      ).rejects.toThrow('más de una Orden de Compra');
    });

    it('toma el purchaseOrder del originalDoc en un update parcial', async () => {
      const payload = payloadConOC({ items: [{ product: 'p1', quantity: 44, receivedQuantity: 0 }] });
      const data: any = { items: [{ product: 'p1', quantityReceived: 2, price: 2 }] };
      await run(data, { payload, operation: 'update', originalDoc: { status: 'draft', purchaseOrder: ['oc1'] } });
      expect(data.items[0].sourcePurchaseOrder).toBe('oc1');
    });

    it('sin OC en el documento ni en el ítem, no inventa vínculo', async () => {
      const payload = payloadConOC(null);
      const data: any = { items: [{ product: 'p1', quantityReceived: 1, price: 2 }] };
      await run(data, { payload });
      expect(data.items[0].sourcePurchaseOrder).toBeUndefined();
    });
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

// payload con los Models crudos que usan los locks de integridad y la anulación
function makeReceptionPayload(overrides: Record<string, any> = {}, opts: { claimOk?: boolean; lotDoc?: any } = {}) {
  const selfModel = {
    findOneAndUpdate: jest.fn().mockResolvedValue(opts.claimOk === false ? null : { _id: 'doc1' }),
    updateOne: jest.fn().mockResolvedValue({}),
    findById: jest.fn().mockResolvedValue(null),
  };
  const lotsModel = { findOne: jest.fn().mockResolvedValue(opts.lotDoc ?? null) };
  const payload = makeMockPayload({
    collections: {
      receptions: { Model: selfModel },
      'inventory-lots': { Model: lotsModel },
    },
    ...overrides,
  });
  return { payload, selfModel, lotsModel };
}

describe('Receptions afterChange — Kardex y descuento de OC', () => {
  const afterChange = getHook(Receptions, 'afterChange');

  it('al completar crea movimientos y actualiza la OC', async () => {
    const { payload, selfModel } = makeReceptionPayload({
      findByID: jest.fn().mockResolvedValue({
        status: 'sent',
        items: [{ product: 'p1', quantity: 10, receivedQuantity: 0 }],
      }),
    });
    await afterChange({
      doc: {
        id: 'r1',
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
    // Reclamó el lock de aplicación
    expect(selfModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'r1', inventoryProcessedAt: null },
      { $set: { inventoryProcessedAt: expect.any(Date) } }
    );
  });

  it('marca la OC como completed cuando no queda pendiente', async () => {
    const { payload } = makeReceptionPayload({
      findByID: jest.fn().mockResolvedValue({
        status: 'sent',
        items: [{ product: 'p1', quantity: 10, receivedQuantity: 6 }],
      }),
    });
    await afterChange({
      doc: { id: 'r2', status: 'completed', receptionNumber: 'R-2', items: [{ product: 'p1', quantityReceived: 4, sourcePurchaseOrder: 'oc1' }] },
      previousDoc: { status: 'draft' },
      req: makeReq(payload),
    });
    expect(payload.update.mock.calls[0][0].data.status).toBe('completed');
  });

  it('no hace nada si no pasa a completed', async () => {
    const { payload } = makeReceptionPayload();
    await afterChange({
      doc: { status: 'draft', items: [{ product: 'p1', quantityReceived: 4 }] },
      previousDoc: { status: 'draft' },
      req: makeReq(payload),
    });
    expect(payload.create).not.toHaveBeenCalled();
  });

  it('idempotencia: lock ya reclamado no re-carga inventario', async () => {
    const { payload } = makeReceptionPayload({}, { claimOk: false });
    await afterChange({
      doc: { id: 'r3', status: 'completed', receptionNumber: 'R-3', items: [{ product: 'p1', quantityReceived: 4 }] },
      previousDoc: { status: 'draft' },
      req: makeReq(payload),
    });
    expect(payload.create).not.toHaveBeenCalled();
    expect(payload.update).not.toHaveBeenCalled();
  });

  it('si falla el descuento de la OC: compensa los movimientos, libera lock y vuelve a draft', async () => {
    const { payload, selfModel } = makeReceptionPayload({
      findByID: jest.fn().mockRejectedValue(new Error('OC caída')), // el update de OC falla
    }, { lotDoc: { _id: 'lote9' } });
    payload.create.mockResolvedValue({ id: 'm1' });
    await expect(
      afterChange({
        doc: { id: 'r4', status: 'completed', receptionNumber: 'R-4', items: [{ product: 'p1', quantityReceived: 4, sourcePurchaseOrder: 'oc1', lotNumber: 'L-9' }] },
        previousDoc: { status: 'draft' },
        req: makeReq(payload),
      })
    ).rejects.toThrow('OC caída');
    // El bug original: este error se tragaba (stock cargado + OC intacta = doble entrada posible).
    // Ahora: compensación out de RECEPTION sobre el lote exacto + lock liberado + draft.
    const comp = payload.create.mock.calls[1][0].data;
    expect(comp).toMatchObject({ type: 'out', warehouse: 'RECEPTION', concept: 'cancellation', quantity: 4, lot: 'lote9' });
    expect(selfModel.updateOne).toHaveBeenCalledWith({ _id: 'r4' }, { $set: { inventoryProcessedAt: null } });
    expect(selfModel.updateOne).toHaveBeenCalledWith({ _id: 'r4' }, { $set: { status: 'draft' } });
  });

  it('anulación: completed→cancelled descarga RECEPTION del lote exacto y restaura la OC', async () => {
    const { payload } = makeReceptionPayload({
      findByID: jest.fn().mockResolvedValue({
        status: 'partial',
        items: [{ product: 'p1', quantity: 10, receivedQuantity: 4 }],
      }),
    }, { lotDoc: { _id: 'loteR' } });
    await afterChange({
      doc: { id: 'r5', status: 'cancelled', receptionNumber: 'R-5', items: [{ product: 'p1', quantityReceived: 4, sourcePurchaseOrder: 'oc1', lotNumber: 'L-R' }] },
      previousDoc: { status: 'completed' },
      req: makeReq(payload),
    });
    const mov = payload.create.mock.calls[0][0].data;
    expect(mov).toMatchObject({ type: 'out', warehouse: 'RECEPTION', concept: 'cancellation', quantity: 4, lot: 'loteR' });
    // OC restaurada: recibido 4-4=0, pendiente 10, status vuelve a 'sent'
    const upd = payload.update.mock.calls[0][0];
    expect(upd.data.items[0].receivedQuantity).toBe(0);
    expect(upd.data.items[0].pendingQuantity).toBe(10);
    expect(upd.data.status).toBe('sent');
  });

  it('doble anulación se omite y un fallo al anular libera el lock de reversión', async () => {
    const already = makeReceptionPayload({}, { claimOk: false });
    await afterChange({
      doc: { id: 'r6', status: 'cancelled', receptionNumber: 'R-6', items: [{ product: 'p1', quantityReceived: 4 }] },
      previousDoc: { status: 'completed' },
      req: makeReq(already.payload),
    });
    expect(already.payload.create).not.toHaveBeenCalled();

    const failing = makeReceptionPayload();
    failing.payload.create.mockRejectedValue(new Error('stock movido a Sala'));
    await expect(
      afterChange({
        doc: { id: 'r7', status: 'cancelled', receptionNumber: 'R-7', items: [{ product: 'p1', quantityReceived: 4 }] },
        previousDoc: { status: 'completed' },
        req: makeReq(failing.payload),
      })
    ).rejects.toThrow('No se pudo anular la recepción');
    expect(failing.selfModel.updateOne).toHaveBeenCalledWith({ _id: 'r7' }, { $set: { inventoryRevertedAt: null } });
    // Fix: restaurar status a 'completed' (Payload ya commiteó 'cancelled')
    expect(failing.selfModel.updateOne).toHaveBeenCalledWith({ _id: 'r7' }, { $set: { status: 'completed' } });
  });
});

describe('Receptions beforeChange — guard de anulación', () => {
  const beforeChange = getHook(Receptions, 'beforeChange');

  const payloadWithLot = (qtyInReception: number) => makeMockPayload({
    collections: { 'inventory-lots': { Model: { findOne: jest.fn().mockResolvedValue({ quantity: qtyInReception }) } } },
  });

  it('bloquea anular si el lote ya no está en RECEPTION (ya facturado a Sala)', async () => {
    await expect(
      beforeChange({
        data: { status: 'cancelled' },
        originalDoc: { status: 'completed', items: [{ product: 'p1', quantityReceived: 20, lotNumber: 'L-1' }] },
        operation: 'update',
        req: makeReq(payloadWithLot(0)),
      })
    ).rejects.toThrow('ya no está en Recepción');
  });

  it('permite anular si el lote sigue completo en RECEPTION', async () => {
    const data = { status: 'cancelled' };
    const out = await beforeChange({
      data,
      originalDoc: { status: 'completed', items: [{ product: 'p1', quantityReceived: 20, lotNumber: 'L-1' }] },
      operation: 'update',
      req: makeReq(payloadWithLot(20)),
    });
    expect(out).toBe(data);
  });
});

describe('Receptions beforeDelete', () => {
  const beforeDelete = getHook(Receptions, 'beforeDelete');

  it('bloquea eliminar recepciones con inventario aplicado (incluye legacy sin flag)', async () => {
    const selfModel = {
      findById: jest.fn()
        .mockResolvedValueOnce({ status: 'completed' })
        .mockResolvedValueOnce({ status: 'draft' }),
      findOneAndUpdate: jest.fn(),
      updateOne: jest.fn(),
    };
    const payload = makeMockPayload({ collections: { receptions: { Model: selfModel } } });
    await expect(beforeDelete({ req: makeReq(payload), id: 'r1' })).rejects.toThrow('No se puede eliminar una recepción');
    await expect(beforeDelete({ req: makeReq(payload), id: 'r2' })).resolves.toBeUndefined();
  });
});

describe('Receptions field purchaseOrder.filterOptions', () => {
  it('excluye las OC completadas', () => {
    const f = findField(Receptions, 'purchaseOrder');
    expect(f.filterOptions()).toEqual({ status: { not_equals: 'completed' } });
  });
});
