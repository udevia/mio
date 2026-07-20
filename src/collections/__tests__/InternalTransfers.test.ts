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

describe('InternalTransfers — afterChange (Kardex dual)', () => {
  const afterChange = getHook(InternalTransfers, 'afterChange');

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

  it('genera salida + entrada por cada item válido; omite qty<=0 y sin product', async () => {
    const payload = makeMockPayload();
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
  });

  it('resuelve producto objeto y funciona sin req.user', async () => {
    const payload = makeMockPayload();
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

  it('propaga error si falla la creación', async () => {
    const payload = makeMockPayload({ create: jest.fn().mockRejectedValue(new Error('boom')) });
    await expect(
      afterChange({
        doc: { id: 't3', status: 'completed', fromWarehouse: 'MAIN', toWarehouse: 'DAMAGED', items: [{ product: 'p1', quantity: 1 }] },
        previousDoc: { status: 'draft' },
        operation: 'update',
        req: makeReq(payload),
      })
    ).rejects.toThrow('Error procesando traspaso para p1: boom');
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
    expect(qty.validate(0)).toBe('La cantidad debe ser mayor estricto a 0. No se permiten traspasos vacíos.');
    expect(qty.validate(5)).toBe(true);
    expect(qty.hooks.beforeChange[0]({ value: 3.00001 })).toBe(3);
  });
});
