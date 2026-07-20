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

describe('InventoryAdjustments — afterChange (genera Kardex)', () => {
  const afterChange = getHook(InventoryAdjustments, 'afterChange');

  it('no hace nada si no pasó a completed', async () => {
    const payload = makeMockPayload();
    await afterChange({
      doc: { status: 'draft', items: [{ product: 'p1', quantity: 5 }] },
      previousDoc: { status: 'draft' },
      operation: 'update',
      req: makeReq(payload),
    });
    expect(payload.create).not.toHaveBeenCalled();
  });

  it('genera movimiento "in" para increase_adjustment y omite qty<=0 y sin product', async () => {
    const payload = makeMockPayload();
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
    const payload = makeMockPayload();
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

  it('propaga error si falla la creación de Kardex', async () => {
    const payload = makeMockPayload({
      create: jest.fn().mockRejectedValue(new Error('stock')),
    });
    await expect(
      afterChange({
        doc: { id: 'adj3', status: 'completed', type: 'increase_adjustment', items: [{ product: 'p1', quantity: 1 }] },
        previousDoc: { status: 'draft' },
        operation: 'update',
        req: makeReq(payload),
      })
    ).rejects.toThrow('Error reservando inventario del producto p1: stock');
  });

  it('no reprocesa si ya estaba completed', async () => {
    const payload = makeMockPayload();
    await afterChange({
      doc: { status: 'completed', items: [{ product: 'p1', quantity: 1 }] },
      previousDoc: { status: 'completed' },
      operation: 'update',
      req: makeReq(payload),
    });
    expect(payload.create).not.toHaveBeenCalled();
  });
});

describe('InventoryAdjustments — validaciones de campos', () => {
  it('items.quantity rechaza <= 0 y acepta > 0', () => {
    const items = findField(InventoryAdjustments, 'items');
    const qty = (items.fields[0].fields as any[]).find((f) => f.name === 'quantity');
    expect(qty.validate(0)).toBe('La cantidad debe ser estrictamente mayor a 0.');
    expect(qty.validate(-1)).toBe('La cantidad debe ser estrictamente mayor a 0.');
    expect(qty.validate(3)).toBe(true);
    // hook beforeChange del campo redondea
    expect(qty.hooks.beforeChange[0]({ value: 2.111159 })).toBeCloseTo(2.1112, 4);
  });

  it('totalItems.beforeChange redondea el valor', () => {
    const total = findField(InventoryAdjustments, 'totalItems');
    expect(total.hooks.beforeChange[0]({ value: 5.99999 })).toBe(6);
  });
});
