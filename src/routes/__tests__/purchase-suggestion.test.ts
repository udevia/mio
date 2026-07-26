jest.mock('payload', () => ({
  __esModule: true,
  default: { find: jest.fn(), create: jest.fn() },
}));

import router from '../purchase-suggestion';
import payload from 'payload';

function getHandler(r: any, method: string, routePath: string) {
  const layer = r.stack.find(
    (l: any) => l.route && l.route.path === routePath && l.route.methods[method]
  );
  if (!layer) throw new Error(`no handler ${method} ${routePath}`);
  const stack = layer.route.stack;
  return stack[stack.length - 1].handle;
}
function makeRes() {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}
const p = payload as any;

beforeEach(() => {
  p.find.mockReset().mockResolvedValue({ docs: [], hasNextPage: false });
  p.create.mockReset().mockResolvedValue({ id: 'po1' });
});

describe('GET /api/purchases/suggestion', () => {
  const h = getHandler(router, 'get', '/api/purchases/suggestion');

  it('200 con dataset vacío', async () => {
    const res = makeRes();
    await h({ query: {} }, res);
    const arg = res.json.mock.calls[0][0];
    expect(arg.success).toBe(true);
    expect(arg.suggestions).toEqual([]);
  });

  it('500 si find falla', async () => {
    p.find.mockRejectedValue(new Error('boom'));
    const res = makeRes();
    await h({ query: {} }, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });

  it('la ventana de ventas filtra por createdAt (no updatedAt)', async () => {
    const res = makeRes();
    await h({ query: {} }, res);
    const ordersCall = p.find.mock.calls.find((c: any) => c[0].collection === 'ordenes');
    expect(ordersCall[0].where.createdAt).toBeDefined();
    expect(ordersCall[0].where.updatedAt).toBeUndefined();
  });

  it('resta las cantidades EN TRÁNSITO (OCs abiertas) del sugerido', async () => {
    p.find.mockImplementation(async ({ collection, where }: any) => {
      if (collection === 'purchase-orders' && where?.status) {
        // 4 pendientes del producto p1 en una OC enviada
        return { docs: [{ items: [{ product: 'p1', quantity: 10, receivedQuantity: 6, pendingQuantity: 4 }] }], hasNextPage: false };
      }
      if (collection === 'ordenes') {
        // demanda: 10 unidades de p1 en la ventana
        return { docs: [{ products: [{ product: 'p1', quantity: 10 }] }], hasNextPage: false };
      }
      if (collection === 'productos' && where?.and) {
        // producto sin stock: target = (10/30)*7*1.2 = 2.8 → ceil 3; con 4 en tránsito → 0
        return { docs: [{ id: 'p1', code: 'C1', title: 'Prod 1', stockMain: 0, stockReception: 0, stockShowroom: 0, lastPurchaseCost: 1 }], hasNextPage: false };
      }
      return { docs: [], hasNextPage: false };
    });

    const res = makeRes();
    await h({ query: { showAll: 'true' } }, res);
    const arg = res.json.mock.calls[0][0];
    const s = arg.suggestions.find((x: any) => x.id === 'p1');
    expect(s.inTransit).toBe(4);
    // Sin el fix el sugerido sería 3 (doble pedido); con el tránsito cubriendo, 0.
    expect(s.suggested).toBe(0);
  });

  it('OC en tránsito sin pendingQuantity usa quantity - receivedQuantity', async () => {
    p.find.mockImplementation(async ({ collection, where }: any) => {
      if (collection === 'purchase-orders' && where?.status) {
        return { docs: [{ items: [{ product: { id: 'p1' }, quantity: 5, receivedQuantity: 2 }] }], hasNextPage: false };
      }
      if (collection === 'productos' && where?.and) {
        return { docs: [{ id: 'p1', code: 'C1', title: 'Prod 1', stockMain: 0 }], hasNextPage: false };
      }
      return { docs: [], hasNextPage: false };
    });
    const res = makeRes();
    await h({ query: { showAll: 'true' } }, res);
    const s = res.json.mock.calls[0][0].suggestions.find((x: any) => x.id === 'p1');
    expect(s.inTransit).toBe(3);
  });

  it('OC con línea de UNIDAD detal acredita el tránsito al bulto padre dividido por capacity', async () => {
    // unidad U1 → bulto B1, 12 uds/bulto. OC pide 24 unidades → 2 bultos en tránsito.
    p.find.mockImplementation(async ({ collection, where }: any) => {
      if (collection === 'productos' && where?.bultoVariant) {
        return { docs: [{ id: 'U1', code: 'U1', bultoVariant: 'B1', unitsPerBulto: 12 }], hasNextPage: false };
      }
      if (collection === 'purchase-orders' && where?.status) {
        return { docs: [{ items: [{ product: 'U1', quantity: 24, pendingQuantity: 24 }] }], hasNextPage: false };
      }
      if (collection === 'productos' && where?.and) {
        // el producto evaluado es el BULTO padre (las unidades se filtran por bultoVariant)
        return { docs: [{ id: 'B1', code: 'B1', title: 'Bulto', stockMain: 0, lastPurchaseCost: 1 }], hasNextPage: false };
      }
      return { docs: [], hasNextPage: false };
    });
    const res = makeRes();
    await h({ query: { showAll: 'true' } }, res);
    const s = res.json.mock.calls[0][0].suggestions.find((x: any) => x.id === 'B1');
    // 24 unidades / 12 = 2 bultos en tránsito, acreditados al padre B1 (antes quedaba huérfano)
    expect(s.inTransit).toBe(2);
  });

  it('la ventana moderna acota por ERP_START_DATE (greater_than_equal), no solo dateThreshold', async () => {
    let ordenesWhere: any;
    p.find.mockImplementation(async ({ collection, where }: any) => {
      if (collection === 'ordenes') { ordenesWhere = where; }
      return { docs: [], hasNextPage: false };
    });
    await h({ query: { days: '180' } }, makeRes()); // 180d retrocede antes del 2026-03-23
    expect(ordenesWhere.createdAt.greater_than_equal).toBeDefined();
    // la cota es la fecha más tardía: ERP_START_DATE (2026-03-23), no dateThreshold (~ene)
    expect(ordenesWhere.createdAt.greater_than_equal >= '2026-03-23').toBe(true);
  });
});

describe('POST /api/purchases/bulk-po', () => {
  const h = getHandler(router, 'post', '/api/purchases/bulk-po');

  it('400 si faltan datos', async () => {
    const res = makeRes();
    await h({ body: { supplierId: 's1', items: [] } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('crea la OC sin fijar el poNumber (lo asigna el contador de la colección)', async () => {
    const res = makeRes();
    await h({ body: { supplierId: 's1', items: [{ id: 'p1', suggested: 3, cost: 2 }] } }, res);
    const createArg = p.create.mock.calls[0][0];
    // La ruta ya NO genera el correlativo (evita la colisión con el hook de la colección);
    // delega en el beforeChange de purchase-orders (contador atómico compartido).
    expect(createArg.data.poNumber).toBeUndefined();
    expect(createArg.collection).toBe('purchase-orders');
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });

  it('500 si create falla', async () => {
    p.create.mockRejectedValue(new Error('boom'));
    const res = makeRes();
    await h({ body: { supplierId: 's1', items: [{ id: 'p1', suggested: 1 }] } }, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});
