// Tests dirigidos a las RAMAS de las funciones de consulta que el smoke test
// masivo (queries.test.ts) no recorre: switches de período (week/year/today/
// quarter), comparadores de sort (necesitan >=2 elementos), ramas de
// id-no-encontrado, groupBy day/week/month y actualizaciones first/last.
// payload está stubeado por jest.config; reasignamos find/findByID.

import payload from 'payload';
import * as Q from '../queries';
import * as QE from '../queries-extended';
import * as QA from '../queries-additional';

const p = payload as any;

function fr(docs: any[], totalDocs?: number) {
  return { docs, totalDocs: totalDocs ?? docs.length, totalPages: 1, page: 1, limit: 100 };
}

// find sensible a la colección; default = vacío
function setFind(map: Record<string, any>, dflt?: any) {
  p.find = jest.fn((args: any) => Promise.resolve(map[args.collection] ?? dflt ?? fr([])));
}

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  p.find = jest.fn().mockResolvedValue(fr([]));
  p.findByID = jest.fn().mockResolvedValue(null);
});

afterEach(() => jest.restoreAllMocks());

// ============================ queries.ts ============================

describe('queries.ts — ramas de período y sort', () => {
  it.each(['today', 'week', 'year'])('getSalesSummary period=%s arma el filtro', async (period) => {
    p.find = jest.fn().mockResolvedValue(fr([{ total: 10, status: { name: 'X' } }]));
    const res = await Q.getSalesSummary({ period: period as any });
    expect(res.totalOrders).toBe(1);
    expect(p.find.mock.calls[0][0].where.createdAt.greater_than_equal).toBeDefined();
  });

  it('getPendingOrders sin estados pendientes retorna vacío', async () => {
    p.find = jest.fn().mockResolvedValue(fr([]));
    const res = await Q.getPendingOrders();
    expect(res).toEqual({ orders: [], count: 0 });
  });

  it.each(['week', 'year'])('getTopSellingProducts period=%s ordena por cantidad', async (period) => {
    const order = {
      products: [
        { product: { id: 'p1', title: 'P1' }, quantity: 1, price: 10 },
        { product: { id: 'p2', title: 'P2' }, quantity: 5, price: 20 },
      ],
    };
    p.find = jest.fn().mockResolvedValue(fr([order]));
    const res = await Q.getTopSellingProducts({ period: period as any, limit: 10 });
    expect(res[0].title).toBe('P2');
    expect(res).toHaveLength(2);
  });

  it('getTopCustomers actualiza lastOrder y ordena (total y orders)', async () => {
    const orders = [
      { user: { id: 'u1', name: 'A', email: 'a', phone: '1' }, total: 100, createdAt: '2024-01-01' },
      { user: { id: 'u1', name: 'A', email: 'a', phone: '1' }, total: 50, createdAt: '2024-06-01' },
      { user: { id: 'u2', name: 'B', email: 'b', phone: '2' }, total: 200, createdAt: '2024-03-01' },
    ];
    p.find = jest.fn().mockResolvedValue(fr(orders));
    const byTotal = await Q.getTopCustomers({ sortBy: 'total' });
    expect(byTotal[0].name).toBe('B');
    const byOrders = await Q.getTopCustomers({ sortBy: 'orders' });
    expect(byOrders[0].totalOrders).toBe(2);
  });

  it('getCustomerInfo con email devuelve clientes con órdenes', async () => {
    setFind({
      users: fr([{ id: 'u1', name: 'Ana', email: 'ana@x.com', phone: '1' }]),
      ordenes: fr([{ number: 1, total: 100, status: { name: 'OK' }, createdAt: '2024-01-01' }]),
    });
    const res = await Q.getCustomerInfo({ email: 'ana@x.com' });
    expect(Array.isArray(res)).toBe(true);
    expect(res[0].name).toBe('Ana');
    expect(res[0].totalSpent).toBe('100.00');
  });

  it('getCustomerInfo sin coincidencias devuelve mensaje', async () => {
    setFind({ users: fr([]) });
    const res = await Q.getCustomerInfo({ name: 'zzz' });
    expect(res.message).toMatch(/No se encontraron/);
  });

  it('getCustomerInfo por teléfono arma el filtro OR', async () => {
    setFind({ users: fr([]) });
    await Q.getCustomerInfo({ phone: '123' });
    const where = p.find.mock.calls[0][0].where;
    expect(where.or).toContainEqual({ phone: { contains: '123' } });
  });

  it.each(['week', 'year'])('getSalesByCategory period=%s agrupa y ordena', async (period) => {
    setFind({
      categorias: fr([{ id: 'c1', name: 'Cat1' }, { id: 'c2', name: 'Cat2' }]),
      ordenes: fr([
        {
          products: [
            { product: { categories: [{ id: 'c1' }] }, quantity: 1, price: 10 },
            { product: { categories: [{ id: 'c2' }] }, quantity: 2, price: 20 },
          ],
        },
      ]),
    });
    const res = await Q.getSalesByCategory({ period: period as any });
    expect(res).toHaveLength(2);
  });
});

// ======================= queries-additional.ts =======================

describe('queries-additional.ts — ramas', () => {
  it('countProducts con filtros de stock y featured', async () => {
    p.find = jest.fn().mockResolvedValue(fr([], 5));
    await QA.countProducts({ minStock: 1, maxStock: 10, featured: true });
    const where = p.find.mock.calls[0][0].where;
    expect(where.quantity.greater_than_equal).toBe(1);
    expect(where.quantity.less_than_equal).toBe(10);
    expect(where.featured.equals).toBe(true);
  });

  it('countProductsByCategory ordena por conteo', async () => {
    setFind({
      categorias: fr([{ id: 'c1', name: 'A' }, { id: 'c2', name: 'B' }]),
      productos: fr([], 3),
    });
    const res = await QA.countProductsByCategory();
    expect(res.counts).toHaveLength(2);
  });

  it('countProductsByStockLevel clasifica todos los niveles', async () => {
    p.find = jest.fn().mockResolvedValue(fr([
      { quantity: 0 }, { quantity: 5 }, { quantity: 30 }, { quantity: 70 }, { quantity: 150 },
    ]));
    const res = await QA.countProductsByStockLevel();
    expect(res.byLevel).toEqual({ outOfStock: 1, lowStock: 1, mediumStock: 1, highStock: 1, veryHighStock: 1 });
  });

  it('countProductsByRubro agrupa y ordena', async () => {
    p.find = jest.fn().mockResolvedValue(fr([{ rubro: 'R1' }, { rubro: 'R2' }, { rubro: 'R1' }]));
    const res = await QA.countProductsByRubro();
    expect(res.byRubro[0].rubro).toBe('R1');
  });

  it.each(['week', 'year'])('getCustomerPurchasedProducts period=%s', async (period) => {
    p.find = jest.fn().mockResolvedValue(fr([
      { createdAt: '2024-03-01', products: [{ product: { id: 'p1', title: 'P1' }, quantity: 1, price: 10 }] },
    ]));
    const res = await QA.getCustomerPurchasedProducts({ customerId: 'u1', period: period as any });
    expect(res.customerId).toBe('u1');
  });

  it('getCustomerPurchasedProducts actualiza first/last purchase y ordena', async () => {
    const orders = [
      {
        createdAt: '2024-03-01', products: [
          { product: { id: 'p1', title: 'P1' }, quantity: 1, price: 10 },
          { product: { id: 'p2', title: 'P2' }, quantity: 9, price: 5 },
        ],
      },
      { createdAt: '2024-01-01', products: [{ product: { id: 'p1', title: 'P1' }, quantity: 2, price: 10 }] },
      { createdAt: '2024-06-01', products: [{ product: { id: 'p1', title: 'P1' }, quantity: 1, price: 10 }] },
    ];
    p.find = jest.fn().mockResolvedValue(fr(orders));
    const res = await QA.getCustomerPurchasedProducts({ customerId: 'u1' });
    expect(res.products).toHaveLength(2);
    const p1 = res.products.find((x: any) => x.product.id === 'p1');
    expect(p1.firstPurchase).toBe('2024-01-01');
    expect(p1.lastPurchase).toBe('2024-06-01');
  });

  it('getCustomerProductsByCategory agrupa y ordena por categoría', async () => {
    p.find = jest.fn().mockResolvedValue(fr([
      {
        createdAt: '2024-03-01', products: [
          { product: { id: 'p1', title: 'P1', categories: [{ id: 'c1', name: 'Cat1' }] }, quantity: 1, price: 10 },
          { product: { id: 'p2', title: 'P2', categories: [{ id: 'c2', name: 'Cat2' }] }, quantity: 2, price: 20 },
        ],
      },
    ]));
    const res = await QA.getCustomerProductsByCategory({ customerId: 'u1' });
    expect(res.byCategory).toHaveLength(2);
  });

  it('getCustomerProductsByRubro agrupa y ordena por rubro', async () => {
    p.find = jest.fn().mockResolvedValue(fr([
      {
        createdAt: '2024-03-01', products: [
          { product: { id: 'p1', title: 'P1', rubro: 'R1' }, quantity: 1, price: 10 },
          { product: { id: 'p2', title: 'P2', rubro: 'R2' }, quantity: 2, price: 20 },
        ],
      },
    ]));
    const res = await QA.getCustomerProductsByRubro({ customerId: 'u1' });
    expect(res.byRubro).toHaveLength(2);
  });

  it.each(['discount', 'price'])('getProductsOnSale sortBy=%s', async (sortBy) => {
    p.find = jest.fn().mockResolvedValue(fr([
      { id: 'p1', title: 'P1', price: 100, sale_price: 80, quantity: 1 },
      { id: 'p2', title: 'P2', price: 50, sale_price: 20, quantity: 1 },
    ]));
    const res = await QA.getProductsOnSale({ sortBy: sortBy as any });
    expect(res.products).toHaveLength(2);
  });

  it('getCustomerDetailedStats actualiza first/last order', async () => {
    setFind({
      users: fr([{ id: 'u1' }], 1),
      ordenes: fr([
        { user: { id: 'u1' }, total: 100, createdAt: '2024-03-01' },
        { user: { id: 'u1' }, total: 50, createdAt: '2024-06-01' },
        { user: { id: 'u1' }, total: 20, createdAt: '2024-01-01' },
      ]),
    });
    const res = await QA.getCustomerDetailedStats();
    expect(res.customersWithOrders).toBe(1);
  });

  it.each(['quarter', 'year'])('getInactiveCustomers period=%s', async (period) => {
    setFind({ ordenes: fr([{ user: { id: 'u1' } }]), users: fr([{ id: 'u2', name: 'B' }]) });
    const res = await QA.getInactiveCustomers({ period: period as any });
    expect(res.period).toBe(period);
  });

  it('getProductStatistics contabiliza productos sin stock', async () => {
    p.find = jest.fn().mockResolvedValue(fr([
      { quantity: 0, price: 10, sale_price: 8, featured: true },
      { quantity: 5, price: 20 },
    ]));
    const res = await QA.getProductStatistics();
    expect(res.outOfStock).toBe(1);
    expect(res.withDiscount).toBe(1);
    expect(res.featured).toBe(1);
  });

  it('getOrdersByAmountRange filtra fuera de rango (min y max)', async () => {
    p.find = jest.fn().mockResolvedValue(fr([
      { number: 1, total: 5, status: { name: 'x' }, user: {} },
      { number: 2, total: 5000, status: { name: 'x' }, user: {} },
      { number: 3, total: 100, status: { name: 'x' }, user: {} },
    ]));
    const res = await QA.getOrdersByAmountRange({ minAmount: 10, maxAmount: 1000 });
    expect(res.total).toBe(1);
    expect(res.orders[0].number).toBe(3);
  });

  it('countOrdersByStatus agrupa y ordena', async () => {
    p.find = jest.fn().mockResolvedValue(fr([
      { status: { name: 'A' } }, { status: { name: 'B' } }, { status: { name: 'A' } },
    ]));
    const res = await QA.countOrdersByStatus();
    expect(res.byStatus[0].status).toBe('A');
  });

  it('getAverageOrdersPerPeriod sin órdenes retorna 0', async () => {
    p.find = jest.fn().mockResolvedValue(fr([], 0));
    const res = await QA.getAverageOrdersPerPeriod({ period: 'day' });
    expect(res.average).toBe(0);
  });

  it.each(['day', 'week', 'month'])('getAverageOrdersPerPeriod period=%s calcula promedio', async (period) => {
    p.find = jest.fn().mockResolvedValue(fr([{ createdAt: '2024-06-01' }, { createdAt: '2024-01-01' }], 2));
    const res = await QA.getAverageOrdersPerPeriod({ period: period as any, startDate: '2024-01-01', endDate: '2024-06-01' });
    expect(res.totalOrders).toBe(2);
  });
});

// ======================== queries-extended.ts ========================

describe('queries-extended.ts — ramas de id/no-encontrado', () => {
  it('getOrderById sin params retorna error', async () => {
    expect((await QE.getOrderById({})).error).toBeDefined();
  });
  it('getOrderById no encontrada', async () => {
    setFind({ ordenes: fr([]) });
    expect((await QE.getOrderById({ orderId: 'x' })).error).toBe('Orden no encontrada');
  });
  it('getOrderById por orderNumber arma el filtro', async () => {
    setFind({ ordenes: fr([{ id: 'o1', number: 100, total: 10, products: [] }]) });
    await QE.getOrderById({ orderNumber: '100' });
    expect(p.find.mock.calls[0][0].where.number.equals).toBe('100');
  });
  it('getProducts con minStock/maxStock arma filtro', async () => {
    p.find = jest.fn().mockResolvedValue(fr([]));
    await QE.getProducts({ minStock: 1, maxStock: 5 });
    const where = p.find.mock.calls[0][0].where;
    expect(where.quantity.greater_than_equal).toBe(1);
    expect(where.quantity.less_than_equal).toBe(5);
  });
  it('getProductById sin params retorna error', async () => {
    expect((await QE.getProductById({})).error).toBeDefined();
  });
  it('getProductById no encontrado', async () => {
    setFind({ productos: fr([]) });
    expect((await QE.getProductById({ sku: 'x' })).error).toBe('Producto no encontrado');
  });
  it('getProductById por code arma el filtro OR', async () => {
    setFind({ productos: fr([]) });
    await QE.getProductById({ code: 'C1' });
    const where = p.find.mock.calls[0][0].where;
    expect(where.or).toContainEqual({ code: { equals: 'C1' } });
  });
  it('getCategories con featured y children', async () => {
    setFind({ categorias: fr([{ id: 'c1', name: 'C', children: [{ id: 'c2', name: 'D' }] }]) });
    const res = await QE.getCategories({ featured: true });
    expect(res[0].children).toHaveLength(1);
  });
  it('getCategoryById no encontrada', async () => {
    p.findByID = jest.fn().mockResolvedValue(null);
    expect((await QE.getCategoryById({ categoryId: 'x' })).error).toBeDefined();
  });
  it('getCategoryById con children e includeProducts', async () => {
    p.findByID = jest.fn().mockResolvedValue({ id: 'c1', name: 'C', children: [{ id: 'c2', name: 'D' }] });
    setFind({ productos: fr([{ id: 'p1', title: 'P' }]) });
    const res = await QE.getCategoryById({ categoryId: 'c1', includeProducts: true });
    expect(res.children).toHaveLength(1);
    expect(res.productsCount).toBeDefined();
  });
  it('getUsers con role arma filtro', async () => {
    p.find = jest.fn().mockResolvedValue(fr([{ id: 'u1', name: 'A' }]));
    await QE.getUsers({ role: 'admin' });
    expect(p.find.mock.calls[0][0].where.role.equals).toBe('admin');
  });
  it('getUserById no encontrado', async () => {
    p.findByID = jest.fn().mockResolvedValue(null);
    expect((await QE.getUserById({ userId: 'x' })).error).toBeDefined();
  });
  it('getUserById con includeOrders', async () => {
    p.findByID = jest.fn().mockResolvedValue({ id: 'u1', name: 'A', email: 'a' });
    setFind({ ordenes: fr([{ number: 1, total: 10, status: { name: 'x' }, user: {} }]) });
    const res = await QE.getUserById({ userId: 'u1', includeOrders: true });
    expect(res.ordersCount).toBeDefined();
  });
});

describe('queries-extended.ts — períodos, groupBy y sort', () => {
  it.each(['day', 'week', 'month'])('getRevenueByPeriod groupBy=%s', async (groupBy) => {
    setFind({
      ordenes: fr([
        { number: 1, total: 100, createdAt: '2024-01-01T00:00:00Z', status: { name: 'x' }, user: {} },
        { number: 2, total: 200, createdAt: '2024-03-15T00:00:00Z', status: { name: 'x' }, user: {} },
      ]),
    });
    const res = await QE.getRevenueByPeriod({ startDate: '2024-01-01', endDate: '2024-12-31', groupBy: groupBy as any });
    expect(Array.isArray(res)).toBe(true);
    expect(res.length).toBeGreaterThanOrEqual(1);
  });

  it.each(['week', 'year'])('getProductPerformance period=%s con match de producto', async (period) => {
    setFind({
      ordenes: fr([{ products: [{ product: { id: 'p1', title: 'P1' }, quantity: 3, price: 10 }] }]),
      productos: fr([{ id: 'p1', title: 'P1', sku: 's', price: 10 }]),
    });
    const res = await QE.getProductPerformance({ productId: 'p1', period: period as any });
    expect(res.unitsSold).toBe(3);
  });

  it.each(['week', 'year'])('getCustomerOrders period=%s', async (period) => {
    setFind({ ordenes: fr([{ number: 1, total: 10, status: { name: 'x' }, user: {}, createdAt: '2024-01-01' }]) });
    const res = await QE.getCustomerOrders({ customerId: 'u1', period: period as any });
    expect(res.totalDocs).toBeDefined();
  });

  it.each(['week', 'year'])('getNewCustomers period=%s detecta nuevos (deduplica)', async (period) => {
    const now = new Date().toISOString();
    // Dos órdenes del mismo usuario: la 2da recorre newCustomers.find(...) y deduplica
    setFind({
      ordenes: fr([
        { user: { id: 'u1', name: 'A', email: 'a' }, createdAt: now },
        { user: { id: 'u1', name: 'A', email: 'a' }, createdAt: now },
      ]),
    });
    const res = await QE.getNewCustomers({ period: period as any });
    expect(res.count).toBe(1);
  });

  it.each(['week', 'year'])('getRepeatCustomers period=%s', async (period) => {
    setFind({
      ordenes: fr([
        { user: { id: 'u1', name: 'A', email: 'a' } },
        { user: { id: 'u1', name: 'A', email: 'a' } },
      ]),
    });
    const res = await QE.getRepeatCustomers({ period: period as any });
    expect(res.count).toBe(1);
  });

  it.each(['week', 'year'])('getTrends metric=sales period=%s', async (period) => {
    setFind({ ordenes: fr([{ number: 1, total: 100, createdAt: '2024-01-01T00:00:00Z', status: { name: 'x' }, user: {} }]) });
    const res = await QE.getTrends({ metric: 'sales', period: period as any, groupBy: 'day' });
    expect(Array.isArray(res)).toBe(true);
  });

  it.each(['day', 'week', 'month'])('getTrends metric=orders groupBy=%s', async (groupBy) => {
    setFind({
      ordenes: fr([
        { number: 1, total: 100, createdAt: '2024-01-01T00:00:00Z', status: { name: 'x' }, user: {} },
        { number: 2, total: 50, createdAt: '2024-03-01T00:00:00Z', status: { name: 'x' }, user: {} },
      ]),
    });
    const res = await QE.getTrends({ metric: 'orders', period: 'month', groupBy: groupBy as any });
    expect(Array.isArray(res)).toBe(true);
  });

  it('getTrends con métrica no soportada retorna error', async () => {
    const res = await QE.getTrends({ metric: 'customers' as any, period: 'month' });
    expect(res.error).toBeDefined();
  });

  it('comparePeriods metric=sales', async () => {
    setFind({ ordenes: fr([{ total: 100, status: { name: 'x' }, createdAt: '2024-01-01' }]) });
    const res = await QE.comparePeriods({
      metric: 'sales', period1Start: '2024-01-01', period1End: '2024-01-31', period2Start: '2024-02-01', period2End: '2024-02-28',
    });
    expect(res.trend).toBeDefined();
  });

  it('comparePeriods metric=orders', async () => {
    setFind({ ordenes: fr([{ number: 1, total: 10, status: { name: 'x' }, user: {}, createdAt: '2024-01-01' }], 3) });
    const res = await QE.comparePeriods({
      metric: 'orders', period1Start: 'a', period1End: 'b', period2Start: 'c', period2End: 'd',
    });
    expect(res.trend).toBeDefined();
  });

  it('comparePeriods metric no soportada retorna error', async () => {
    const res = await QE.comparePeriods({
      metric: 'customers' as any, period1Start: 'a', period1End: 'b', period2Start: 'c', period2End: 'd',
    });
    expect(res.error).toBeDefined();
  });

  it.each(['week', 'year'])('getCategoryPerformance period=%s con productos en categoría', async (period) => {
    setFind({
      ordenes: fr([{
        products: [
          { product: { id: 'p1', categories: [{ id: 'c1' }] }, quantity: 2, price: 10 },
          { product: { id: 'p2', categories: [{ id: 'c1' }] }, quantity: 3, price: 20 },
        ],
      }]),
    });
    p.findByID = jest.fn().mockResolvedValue({ id: 'c1', name: 'Cat1' });
    const res = await QE.getCategoryPerformance({ categoryId: 'c1', period: period as any });
    expect(res.unitsSold).toBe(5);
    expect(res.productsCount).toBe(2);
  });

  it('compareCategories mapea resultados (metric=units)', async () => {
    setFind({ ordenes: fr([{ products: [{ product: { id: 'p1', categories: [{ id: 'c1' }] }, quantity: 1, price: 10 }] }]) });
    p.findByID = jest.fn().mockResolvedValue({ id: 'c1', name: 'Cat1' });
    const res = await QE.compareCategories({ categoryIds: ['c1', 'c2'], metric: 'units' });
    expect(res).toHaveLength(2);
  });

  it.each(['today', 'week', 'year'])('getTotalTaxes period=%s', async (period) => {
    setFind({ ordenes: fr([{ products: [{ product: { tax: 16 }, quantity: 2, price: 10 }] }]) });
    const res = await QE.getTotalTaxes({ period: period as any });
    expect(res.totalTaxes).toBeDefined();
  });

  it('getTotalTaxes con startDate/endDate', async () => {
    setFind({ ordenes: fr([{ products: [{ product: { tax: 16 }, quantity: 1, price: 10 }] }]) });
    const res = await QE.getTotalTaxes({ startDate: '2024-01-01', endDate: '2024-12-31' });
    expect(res.period).toBe('custom');
  });

  it('getRevenueBreakdown groupBy=category (period today)', async () => {
    setFind({ categorias: fr([{ id: 'c1', name: 'C' }]), ordenes: fr([]) });
    const res = await QE.getRevenueBreakdown({ period: 'today', groupBy: 'category' });
    expect(res).toBeDefined();
  });

  it.each(['week', 'month', 'year'])('getRevenueBreakdown groupBy=day period=%s', async (period) => {
    setFind({ ordenes: fr([{ number: 1, total: 100, createdAt: '2024-01-01T00:00:00Z', status: { name: 'x' }, user: {} }]) });
    const res = await QE.getRevenueBreakdown({ period: period as any, groupBy: 'day' });
    expect(Array.isArray(res)).toBe(true);
  });

  it('getRevenueBreakdown groupBy no soportado retorna error', async () => {
    const res = await QE.getRevenueBreakdown({ groupBy: 'customer' });
    expect(res.error).toBeDefined();
  });

  it.each(['week', 'year'])('getOrderFrequency period=%s con distribución', async (period) => {
    setFind({ ordenes: fr([{ user: { id: 'u1' } }, { user: { id: 'u1' } }, { user: { id: 'u2' } }]) });
    const res = await QE.getOrderFrequency({ period: period as any });
    expect(res.distribution).toHaveLength(2);
  });

  it.each(['today', 'week', 'year'])('getAverageItemsPerOrder period=%s', async (period) => {
    setFind({ ordenes: fr([{ products: [{}, {}] }], 1) });
    const res = await QE.getAverageItemsPerOrder({ period: period as any });
    expect(res.totalItems).toBe(2);
  });

  it.each(['quarter', 'year'])('getCustomerRetention period=%s', async (period) => {
    setFind({ ordenes: fr([{ user: { id: 'u1' } }]) });
    const res = await QE.getCustomerRetention({ period: period as any });
    expect(res.period).toBe(period);
  });
});
