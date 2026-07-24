jest.mock('../../services/kommo/kommo-integration', () => ({
  kommoIntegration: { processOrder: jest.fn().mockResolvedValue(undefined) },
}));

import Orders from '../Orders';
import { kommoIntegration } from '../../services/kommo/kommo-integration';
import { makeMockPayload, makeReq, getHook, findField } from '../../__tests__/helpers';

const beforeChange = getHook(Orders, 'beforeChange');
const afterChange = getHook(Orders, 'afterChange');
const beforeDelete = getHook(Orders, 'beforeDelete');
const afterRead = getHook(Orders, 'afterRead');

// Setup flexible: enruta find/findByID/create/update por implementación
const setup = (opts: any = {}) => {
  const payload = makeMockPayload();
  if (opts.find) payload.find.mockImplementation(opts.find);
  if (opts.findByID) payload.findByID.mockImplementation(opts.findByID);
  if (opts.create) payload.create.mockImplementation(opts.create);
  if (opts.update) payload.update.mockImplementation(opts.update);
  // Models crudos usados por el lock de reversión de inventario (anular/eliminar)
  const ordersModel = {
    findOneAndUpdate: jest.fn().mockResolvedValue(opts.revertClaimOk === false ? null : { _id: 'o1' }),
    updateOne: jest.fn().mockResolvedValue({}),
  };
  const movementsModel = {
    findOne: jest.fn().mockResolvedValue(opts.previousReversal ?? null),
  };
  payload.collections = {
    ordenes: { Model: ordersModel },
    'inventory-movements': { Model: movementsModel },
    ...(opts.collections || {}),
  };
  const req = makeReq(payload, {
    user: opts.user ?? null,
    headers: opts.headers ?? {},
    socket: { remoteAddress: '1.1.1.1' },
    ip: '1.1.1.1',
  });
  return { payload, req, ordersModel, movementsModel };
};

const buildReq = (opts: { user?: any; findByID?: any; find?: any } = {}) => {
  const payload = makeMockPayload();
  if (opts.findByID) payload.findByID.mockImplementation(opts.findByID);
  if (opts.find) payload.find.mockImplementation(opts.find);
  const req = makeReq(payload, {
    user: opts.user ?? null,
    headers: {},
    socket: { remoteAddress: '10.0.0.1' },
    ip: '10.0.0.1',
  });
  return { payload, req };
};

const runCreate = (data: any, opts = {}) => {
  const { req } = buildReq(opts);
  return beforeChange({ data, operation: 'create', req });
};

// Producto activo/válido por defecto
const activeProd = (over: any = {}) => ({
  id: 'p1',
  title: 'Producto X',
  price: 10,
  stockMain: 100,
  lastPurchaseCost: 5,
  inventoryStatus: 'active',
  ...over,
});

const prodByCollection = (prod: any) => async ({ collection }: any) =>
  collection === 'productos' ? prod : null;

describe('Orders — BARRERA DE CHECKOUT (beforeChange create)', () => {
  const baseItem = { product: 'p1', quantity: 2, price: 10 };
  const withProducts = (item: any) => ({ total: 0, products: [item] });

  it('rechaza stock insuficiente en Sala', async () => {
    await expect(
      runCreate(withProducts({ product: 'p1', quantity: 5, price: 10 }), {
        findByID: prodByCollection(activeProd({ stockMain: 1 })),
      })
    ).rejects.toThrow(/stock suficiente en Sala/);
  });

  it('rechaza precio de producto <= 0', async () => {
    await expect(
      runCreate(withProducts(baseItem), {
        findByID: prodByCollection(activeProd({ price: 0 })),
      })
    ).rejects.toThrow(/no tiene un precio válido/);
  });

  it('rechaza precio inferior al costo', async () => {
    await expect(
      runCreate(withProducts({ product: 'p1', quantity: 2, price: 5 }), {
        findByID: prodByCollection(activeProd({ price: 5, lastPurchaseCost: 10 })),
      })
    ).rejects.toThrow(/políticas de venta/);
  });

  it('rechaza producto inactivo/descontinuado', async () => {
    await expect(
      runCreate(withProducts(baseItem), {
        findByID: prodByCollection(activeProd({ inventoryStatus: 'inactive' })),
      })
    ).rejects.toThrow(/ya no está disponible/);
  });

  it('rechaza cambio de precio (carrito vs DB)', async () => {
    await expect(
      runCreate(withProducts({ product: 'p1', quantity: 2, price: 8 }), {
        findByID: prodByCollection(activeProd({ price: 10 })),
      })
    ).rejects.toThrow(/ha cambiado/);
  });

  it('rechaza combo con componente sin stock suficiente', async () => {
    const combo = activeProd({
      id: 'combo1',
      title: 'Combo',
      isCombo: true,
      stockMain: 0,
      comboProducts: [{ product: 'c1', quantity: 2 }],
    });
    const comp = { id: 'c1', title: 'Componente', stockMain: 0 };
    const findByID = async ({ id }: any) => (id === 'c1' ? comp : combo);
    await expect(
      runCreate(withProducts({ product: 'combo1', quantity: 1, price: 10 }), { findByID })
    ).rejects.toThrow(/componente de/);
  });

  it('CAMINO FELIZ: pasa la barrera y asigna número de orden', async () => {
    const data: any = withProducts(baseItem);
    const result = await runCreate(data, {
      findByID: prodByCollection(activeProd()),
    });
    expect(result.number).toBe('ORD-00001');
  });
});

describe('Orders — idempotencia', () => {
  it('bloquea orden duplicada del mismo usuario en el último minuto', async () => {
    const find = async ({ collection }: any) =>
      collection === 'ordenes'
        ? { docs: [{ user: 'u1', total: 100, invoice: null }] }
        : { docs: [] };
    await expect(
      runCreate({ total: 100 }, { user: { id: 'u1', collection: 'users' }, find })
    ).rejects.toThrow(/Ya se ha registrado/);
  });
});

describe('Orders — BARRERA DE PAGO (beforeChange create)', () => {
  it('crédito sin cliente lanza error', async () => {
    await expect(runCreate({ total: 50, isCredit: true })).rejects.toThrow(/sin un cliente/);
  });

  it('crédito con CxC pendiente lanza error de mora', async () => {
    const find = async ({ collection }: any) =>
      collection === 'cxc' ? { docs: [{ id: 'cxc1' }] } : { docs: [] };
    const findByID = async ({ collection }: any) =>
      collection === 'users' ? { id: 'u1', isTaxWithholdingAgent: false } : null;
    await expect(
      runCreate(
        { total: 100, isCredit: true, user: 'u1', invoice: 'inv1' },
        { user: { id: 'admin', collection: 'admins' }, find, findByID }
      )
    ).rejects.toThrow(/facturas pendientes/);
  });

  it('rechaza referencia bancaria de menos de 6 dígitos', async () => {
    await expect(
      runCreate({ total: 100, bankInfo: [{ transaction: '123', amount: '100' }] })
    ).rejects.toThrow(/6 dígitos/);
  });

  it('rechaza pago neto insuficiente', async () => {
    await expect(runCreate({ total: 100 })).rejects.toThrow(/insuficiente/);
  });

  it('CAMINO FELIZ: pago en efectivo VES que cuadra la caja', async () => {
    const data: any = { total: 100, paymentCash: [{ amount: 100, currency: 'VES' }] };
    const result = await runCreate(data);
    expect(result.totalBs).toBe(100);
  });
});

describe('Orders — afterRead', () => {
  it('no repuebla si la petición viene del admin', async () => {
    const doc = { products: [{ product: 'p1' }] };
    const req = { headers: { referer: 'http://x/admin' } };
    const result = await afterRead({ doc, req });
    expect(result).toBe(doc);
  });

  it('repuebla productos en peticiones del storefront', async () => {
    const payload = makeMockPayload();
    payload.findByID.mockResolvedValue({ id: 'p1', title: 'Full', rubro: 'viveres' });
    const doc = { products: [{ product: 'p1', quantity: '1' }] };
    const req = { headers: { referer: 'http://shop' }, payload };
    const result = await afterRead({ doc, req });
    expect(result.products[0].product.title).toBe('Full');
  });
});

describe('Orders — field hooks (redondeo) y validate', () => {
  it('total redondea a 2 decimales como string', () => {
    const hook = findField(Orders, 'total').hooks.beforeChange[0];
    expect(hook({ value: '10.567' })).toBe('10.57');
  });

  it('quantity (item) redondea a 4 decimales como string', () => {
    const hook = findField(Orders, 'quantity').hooks.beforeChange[0];
    expect(hook({ value: '1.234567' })).toBe('1.2346');
  });

  it('discountAmount redondea a 2 decimales numérico', () => {
    const hook = findField(Orders, 'discountAmount').hooks.beforeChange[0];
    expect(hook({ value: 3.14159 })).toBe(3.14);
  });

  it('invoice.validate acepta objeto guest con dni y strings', () => {
    const validate = findField(Orders, 'invoice').validate;
    expect(validate({ dni: '123' }, { req: {} })).toBe(true);
    expect(validate('inv-id', { req: {} })).toBe(true);
  });
});

describe('Orders — access (RBAC)', () => {
  const { access } = Orders as any;
  const superAdmin = { collection: 'admins', role: { isSuperAdmin: true } };
  const adminSinPerm = { collection: 'admins', role: { permissions: {} } };
  it('read: staff todo; cliente sólo sus órdenes; sin sesión denegado', async () => {
    expect(await access.read({ req: { user: { collection: 'supervisores' } } })).toBe(true);
    expect(await access.read({ req: { user: { collection: 'vendedores' } } })).toBe(true);
    expect(await access.read({ req: { user: superAdmin } })).toBe(true);
    expect(await access.read({ req: { user: adminSinPerm } })).toBe(false);
    expect(await access.read({ req: { user: { collection: 'users', id: 'u1' } } })).toEqual({ user: { equals: 'u1' } });
    expect(await access.read({ req: { user: null } })).toBe(false);
  });
  it('update: staff todo; cliente sólo sus órdenes', async () => {
    expect(await access.update({ req: { user: { collection: 'vendedores' } } })).toBe(true);
    expect(await access.update({ req: { user: superAdmin } })).toBe(true);
    expect(await access.update({ req: { user: adminSinPerm } })).toBe(false);
    expect(await access.update({ req: { user: { collection: 'users', id: 'u2' } } })).toEqual({ user: { equals: 'u2' } });
    expect(await access.update({ req: { user: null } })).toBe(false);
  });
  it('create: usuario/vendedor/supervisor permitido; admin según permiso; sin sesión denegado', async () => {
    expect(await access.create({ req: { user: { collection: 'users' } } })).toBe(true);
    expect(await access.create({ req: { user: { collection: 'vendedores' } } })).toBe(true);
    expect(await access.create({ req: { user: { collection: 'supervisores' } } })).toBe(true);
    expect(await access.create({ req: { user: superAdmin } })).toBe(true);
    expect(await access.create({ req: { user: null } })).toBe(false);
  });
  it('delete: sólo admin con permiso de sales', async () => {
    expect(await access.delete({ req: { user: superAdmin } })).toBe(true);
    expect(await access.delete({ req: { user: adminSinPerm } })).toBe(false);
    expect(await access.delete({ req: { user: { collection: 'users' } } })).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// beforeChange create — ramas restantes (idempotencia, número, vendedor, exchange,
// guest, invoice, retención, cupones, pago)
// ─────────────────────────────────────────────────────────────────────────────
describe('Orders — guard anti-inflado (beforeChange update)', () => {
  it('bloquea agregar un producto que no estaba en la orden original', async () => {
    const { req } = setup();
    await expect(
      beforeChange({
        data: { products: [{ product: ['p1'], quantity: '1' }, { product: ['p2'], quantity: '1' }] },
        originalDoc: { products: [{ product: ['p1'], quantity: '1' }] },
        operation: 'update',
        req,
      })
    ).rejects.toThrow('No se pueden agregar productos');
  });

  it('permite editar una orden sin agregar productos nuevos', async () => {
    const { req } = setup();
    const data = { products: [{ product: ['p1'], quantity: '1' }], notes: 'x' };
    await expect(
      beforeChange({ data, originalDoc: { products: [{ product: ['p1'], quantity: '1' }] }, operation: 'update', req })
    ).resolves.toBe(data);
  });

  it('bloquea reactivar una orden anulada (inventario ya repuesto)', async () => {
    const { req } = setup({
      findByID: async ({ collection }: any) => (collection === 'status-orders' ? { name: 'Facturado' } : null),
    });
    await expect(
      beforeChange({
        data: { status: 's-activo' },
        originalDoc: { inventoryReverted: true, status: 's-anulado', products: [] },
        operation: 'update',
        req,
      })
    ).rejects.toThrow('No se puede reactivar una orden anulada');
  });

  it('si falla la consulta del status al reactivar, bloquea igual (status desconocido)', async () => {
    const { req } = setup({ findByID: async () => { throw new Error('status caído'); } });
    await expect(
      beforeChange({
        data: { status: 's-activo' },
        originalDoc: { inventoryReverted: true, status: 's-anulado', products: [] },
        operation: 'update',
        req,
      })
    ).rejects.toThrow('No se puede reactivar una orden anulada');
  });

  it('permite mantener anulada una orden ya revertida (mismo tipo cancelación)', async () => {
    const { req } = setup({
      findByID: async ({ collection }: any) => (collection === 'status-orders' ? { name: 'Cancelado' } : null),
    });
    const data = { status: 's-otro-anulado' };
    await expect(
      beforeChange({ data, originalDoc: { inventoryReverted: true, status: 's-anulado', products: [] }, operation: 'update', req })
    ).resolves.toBe(data);
  });
});

describe('Orders — beforeChange create ramas extra', () => {
  it('idempotencia: bloquea por DNI de invoice coincidente', async () => {
    const { req } = setup({
      find: async ({ collection }: any) =>
        collection === 'ordenes'
          ? { docs: [{ user: null, invoice: { dni: 'V123' } }] }
          : { docs: [] },
    });
    await expect(
      beforeChange({ data: { total: 100, invoice: { dni: 'V123' } }, operation: 'create', req })
    ).rejects.toThrow(/Ya existe una orden/);
  });

  it('idempotencia: oldOrder.user como objeto (mismo usuario) bloquea', async () => {
    const { req } = setup({
      user: { id: 'u9', collection: 'users' },
      find: async ({ collection }: any) =>
        collection === 'ordenes'
          ? { docs: [{ user: { id: 'u9' }, invoice: null }] }
          : { docs: [] },
    });
    await expect(
      beforeChange({ data: { total: 100 }, operation: 'create', req })
    ).rejects.toThrow(/Ya se ha registrado/);
  });

  it('idempotencia: error técnico en find no bloquea (log) y sigue', async () => {
    const { req } = setup({
      find: async ({ collection, sort }: any) => {
        if (collection === 'ordenes' && !sort) throw new Error('db down');
        return { docs: [] };
      },
    });
    const result = await beforeChange({
      data: { total: 100, paymentCash: [{ amount: 100, currency: 'VES' }] },
      operation: 'create',
      req,
    });
    expect(result.number).toBe('ORD-00001');
  });

  it('número: incrementa desde la última orden ORD-XXXXX', async () => {
    const { req } = setup({
      find: async ({ collection, sort }: any) =>
        collection === 'ordenes' && sort ? { docs: [{ number: 'ORD-00041' }] } : { docs: [] },
    });
    const result = await beforeChange({ data: { total: 0 }, operation: 'create', req });
    expect(result.number).toBe('ORD-00042');
  });

  it('número: última orden sin formato ORD- reinicia a 1', async () => {
    const { req } = setup({
      find: async ({ collection, sort }: any) =>
        collection === 'ordenes' && sort ? { docs: [{ number: 'RARO' }] } : { docs: [] },
    });
    const result = await beforeChange({ data: { total: 0 }, operation: 'create', req });
    expect(result.number).toBe('ORD-00001');
  });

  it('createdBy: vendedor como creador', async () => {
    const { req } = setup({ user: { id: 'v1', collection: 'vendedores', email: 'v@x' } });
    const result = await beforeChange({ data: { total: 0 }, operation: 'create', req });
    expect(result.createdBy).toEqual({ relationTo: 'vendedores', value: 'v1' });
  });

  it('createdBy: usuario como creador', async () => {
    const { req } = setup({ user: { id: 'u1', collection: 'users', email: 'u@x' } });
    const result = await beforeChange({ data: { total: 0 }, operation: 'create', req });
    expect(result.createdBy).toEqual({ relationTo: 'users', value: 'u1' });
  });

  it('vendedorId: asocia vendedor encontrado por ID', async () => {
    const { req } = setup({
      findByID: async ({ collection }: any) =>
        collection === 'vendedores' ? { id: 'v2', email: 'v2@x' } : null,
    });
    const result = await beforeChange({
      data: { total: 0, vendedorId: 'v2' },
      operation: 'create',
      req,
    });
    expect(result.createdBy).toEqual({ relationTo: 'vendedores', value: 'v2' });
  });

  it('vendedorId: falla por ID y usa fallback por código', async () => {
    const { req } = setup({
      findByID: async () => {
        throw new Error('no existe');
      },
      find: async ({ collection }: any) =>
        collection === 'vendedores'
          ? { docs: [{ id: 'v3', email: 'v3@x', codigo: 'C3' }] }
          : { docs: [] },
    });
    const result = await beforeChange({
      data: { total: 0, vendedorId: 'bad', vendedorCodigo: 'C3' },
      operation: 'create',
      req,
    });
    expect(result.createdBy).toEqual({ relationTo: 'vendedores', value: 'v3' });
  });

  it('vendedorId: falla por ID y falla también fallback por código (catch)', async () => {
    const { req } = setup({
      findByID: async () => {
        throw new Error('no existe');
      },
      find: async ({ collection }: any) => {
        if (collection === 'vendedores') throw new Error('codigo fail');
        return { docs: [] };
      },
    });
    const result = await beforeChange({
      data: { total: 0, vendedorId: 'bad', vendedorCodigo: 'C3' },
      operation: 'create',
      req,
    });
    expect(result.number).toBe('ORD-00001');
  });

  it('vendedorCodigo: asocia por código', async () => {
    const { req } = setup({
      find: async ({ collection }: any) =>
        collection === 'vendedores'
          ? { docs: [{ id: 'v4', email: 'v4@x' }] }
          : { docs: [] },
    });
    const result = await beforeChange({
      data: { total: 0, vendedorCodigo: 'C4' },
      operation: 'create',
      req,
    });
    expect(result.createdBy).toEqual({ relationTo: 'vendedores', value: 'v4' });
  });

  it('vendedorCodigo: sin coincidencia (log) y catch de error', async () => {
    const noMatch = setup({
      find: async () => ({ docs: [] }),
    });
    await beforeChange({ data: { total: 0, vendedorCodigo: 'NOPE' }, operation: 'create', req: noMatch.req });

    const withErr = setup({
      find: async ({ collection }: any) => {
        if (collection === 'vendedores') throw new Error('boom');
        return { docs: [] };
      },
    });
    const result = await beforeChange({
      data: { total: 0, vendedorCodigo: 'X' },
      operation: 'create',
      req: withErr.req,
    });
    expect(result.number).toBe('ORD-00001');
  });

  it('exchange: captura tasa oficial y especial (string con coma)', async () => {
    const { req } = setup({
      find: async ({ collection }: any) =>
        collection === 'exchange'
          ? { docs: [{ price: '36,5', specialPrice: '40,0' }] }
          : { docs: [] },
    });
    const result = await beforeChange({ data: { total: 0 }, operation: 'create', req });
    expect(result.exchangeRate).toBe(36.5);
    expect(result.specialExchangeRate).toBe(40);
  });

  it('exchange: precio numérico y specialPrice NaN se ignora', async () => {
    const { req } = setup({
      find: async ({ collection }: any) =>
        collection === 'exchange'
          ? { docs: [{ price: 36, specialPrice: 'xyz' }] }
          : { docs: [] },
    });
    const result = await beforeChange({ data: { total: 0 }, operation: 'create', req });
    expect(result.exchangeRate).toBe(36);
    expect(result.specialExchangeRate).toBeUndefined();
  });

  it('exchange: error en find no rompe (catch)', async () => {
    const { req } = setup({
      find: async ({ collection }: any) => {
        if (collection === 'exchange') throw new Error('exch fail');
        return { docs: [] };
      },
    });
    const result = await beforeChange({ data: { total: 0 }, operation: 'create', req });
    expect(result.number).toBe('ORD-00001');
  });

  it('IP: usa x-forwarded-for cuando está presente', async () => {
    const { req } = setup({ headers: { 'x-forwarded-for': '9.9.9.9, 8.8.8.8' } });
    const result = await beforeChange({ data: { total: 0 }, operation: 'create', req });
    expect(result.ip).toBe('9.9.9.9');
  });

  it('barrera: item sin producto se omite (continue)', async () => {
    const { req } = setup();
    const result = await beforeChange({
      data: { total: 0, products: [{ product: null, quantity: 1, price: 1 }] },
      operation: 'create',
      req,
    });
    expect(result.number).toBe('ORD-00001');
  });

  it('barrera: combo con componente sin id se omite (continue) y falla por stock', async () => {
    const combo = activeProd({
      id: 'combo1',
      title: 'Combo',
      isCombo: true,
      stockMain: 0,
      comboProducts: [{ product: null, quantity: 1 }],
    });
    const { req } = setup({ findByID: prodByCollection(combo) });
    await expect(
      beforeChange({
        data: { total: 0, products: [{ product: 'combo1', quantity: 1, price: 10 }] },
        operation: 'create',
        req,
      })
    ).rejects.toThrow(/stock suficiente en Sala/);
  });
});

describe('Orders — beforeChange create: auto-usuario invitado', () => {
  const invoiceObj = { dni: 'V1', email: 'a@b.com', name: 'Juan', phone: '123' };
  const addressObj = { address: 'Calle 1', name: 'Casa' };

  it('usuario existente por email; invoice y address existentes (update invoice)', async () => {
    const { req } = setup({
      find: async ({ collection }: any) => {
        if (collection === 'users') return { docs: [{ id: 'u1', email: 'a@b.com' }] };
        if (collection === 'invoices') return { docs: [{ id: 'inv1', name: 'viejo' }] };
        if (collection === 'addresses') return { docs: [{ id: 'addr1' }] };
        return { docs: [] };
      },
      findByID: async ({ collection }: any) =>
        collection === 'users' ? { id: 'u1', isTaxWithholdingAgent: false } : null,
    });
    const result = await beforeChange({
      data: { total: 0, invoice: { ...invoiceObj }, address: { ...addressObj } },
      operation: 'create',
      req,
    });
    expect(result.user).toBe('u1');
    expect(result.invoice).toBe('inv1');
    expect(result.address).toBe('addr1');
  });

  it('update de invoice existente lanza error (catch) pero continúa', async () => {
    const { req } = setup({
      find: async ({ collection }: any) => {
        if (collection === 'users') return { docs: [{ id: 'u1', email: 'a@b.com' }] };
        if (collection === 'invoices') return { docs: [{ id: 'inv1' }] };
        return { docs: [] };
      },
      findByID: async () => ({ id: 'u1', isTaxWithholdingAgent: false }),
      update: async () => {
        throw new Error('update fail');
      },
    });
    const result = await beforeChange({
      data: { total: 0, invoice: { ...invoiceObj } },
      operation: 'create',
      req,
    });
    expect(result.invoice).toBe('inv1');
  });

  it('usuario encontrado por DNI en invoices; crea invoice y address nuevos', async () => {
    const { req } = setup({
      // Búsqueda por DNI (where.dni) devuelve el invoice con usuario; la búsqueda de
      // invoice existente del usuario (where.and) va vacía para forzar la creación.
      find: async ({ collection, where }: any) => {
        if (collection === 'invoices' && where && !where.and) return { docs: [{ user: 'u2' }] };
        return { docs: [] };
      },
      findByID: async ({ collection }: any) =>
        collection === 'users' ? { id: 'u2', isTaxWithholdingAgent: false } : null,
      create: async ({ collection }: any) => {
        if (collection === 'invoices') return { id: 'invNew' };
        if (collection === 'addresses') return { id: 'addrNew' };
        return { id: 'x' };
      },
    });
    const result = await beforeChange({
      data: { total: 0, invoice: { dni: 'V2' }, address: { ...addressObj } },
      operation: 'create',
      req,
    });
    expect(result.user).toBe('u2');
    expect(result.invoice).toBe('invNew');
    expect(result.address).toBe('addrNew');
  });

  it('crea nuevo usuario cuando no existe', async () => {
    const { req } = setup({
      find: async () => ({ docs: [] }),
      findByID: async () => ({ isTaxWithholdingAgent: false }),
      create: async ({ collection }: any) => {
        if (collection === 'users') return { id: 'u3' };
        if (collection === 'invoices') return { id: 'invN' };
        if (collection === 'addresses') return { id: 'addrN' };
        return { id: 'x' };
      },
    });
    const result = await beforeChange({
      data: { total: 0, invoice: { dni: 'V3', email: 'n@b.com', name: 'New', phone: '9' }, address: { address: 'Av 2' } },
      operation: 'create',
      req,
    });
    expect(result.user).toBe('u3');
    expect(result.invoice).toBe('invN');
  });

  it('crear usuario: error duplicado -> reintento encuentra usuario', async () => {
    let usersCalls = 0;
    const { req } = setup({
      find: async ({ collection }: any) => {
        if (collection === 'users') {
          usersCalls += 1;
          return usersCalls === 1 ? { docs: [] } : { docs: [{ id: 'uDup' }] };
        }
        return { docs: [] };
      },
      findByID: async () => ({ isTaxWithholdingAgent: false }),
      create: async ({ collection }: any) => {
        if (collection === 'users') throw new Error('E11000 duplicate key');
        return { id: 'x' };
      },
    });
    const result = await beforeChange({
      data: { total: 0, invoice: { dni: 'V4', email: 'd@b.com' } },
      operation: 'create',
      req,
    });
    expect(result.user).toBe('uDup');
  });

  it('crear usuario: error duplicado y reintento vacío -> catch externo', async () => {
    const { req } = setup({
      find: async () => ({ docs: [] }),
      create: async ({ collection }: any) => {
        if (collection === 'users') throw new Error('duplicate key');
        return { id: 'x' };
      },
    });
    const result = await beforeChange({
      data: { total: 0, invoice: { dni: 'V5', email: 'e@b.com' } },
      operation: 'create',
      req,
    });
    expect(result.user).toBeUndefined();
  });

  it('crear usuario: error no-duplicado -> catch externo', async () => {
    const { req } = setup({
      find: async () => ({ docs: [] }),
      create: async ({ collection }: any) => {
        if (collection === 'users') throw new Error('otro error');
        return { id: 'x' };
      },
    });
    const result = await beforeChange({
      data: { total: 0, invoice: { dni: 'V6', email: 'f@b.com' } },
      operation: 'create',
      req,
    });
    expect(result.user).toBeUndefined();
  });
});

describe('Orders — beforeChange create: auto-invoice y retención', () => {
  it('auto-asigna invoice del historial (user string)', async () => {
    const { req } = setup({
      find: async ({ collection }: any) =>
        collection === 'invoices' ? { docs: [{ id: 'invHist' }] } : { docs: [] },
      findByID: async () => ({ isTaxWithholdingAgent: false }),
    });
    const result = await beforeChange({
      data: { total: 0, user: 'u1' },
      operation: 'create',
      req,
    });
    expect(result.invoice).toBe('invHist');
  });

  it('auto-crea invoice desde perfil (user objeto)', async () => {
    const { req } = setup({
      find: async () => ({ docs: [] }),
      findByID: async ({ collection }: any) =>
        collection === 'users' ? { id: 'u2', name: 'Perfil', email: 'p@b.com', isTaxWithholdingAgent: false } : null,
      create: async ({ collection }: any) => (collection === 'invoices' ? { id: 'invAuto' } : { id: 'x' }),
    });
    const result = await beforeChange({
      data: { total: 0, user: { id: 'u2' } },
      operation: 'create',
      req,
    });
    expect(result.invoice).toBe('invAuto');
  });

  it('auto-invoice: error en find (catch)', async () => {
    const { req } = setup({
      find: async ({ collection }: any) => {
        if (collection === 'invoices') throw new Error('inv fail');
        return { docs: [] };
      },
      findByID: async () => ({ isTaxWithholdingAgent: false }),
    });
    const result = await beforeChange({
      data: { total: 0, user: 'u3' },
      operation: 'create',
      req,
    });
    expect(result.number).toBe('ORD-00001');
  });

  it('retención 75% para agente de retención', async () => {
    const { req } = setup({
      findByID: async ({ collection }: any) =>
        collection === 'users' ? { id: 'u1', isTaxWithholdingAgent: true } : null,
    });
    const result = await beforeChange({
      data: { total: 0, user: 'u1', invoice: 'inv1', tax: 100 },
      operation: 'create',
      req,
    });
    expect(result.withholdingAmount).toBe(75);
  });

  it('retención: error en findByID (catch)', async () => {
    const { req } = setup({
      findByID: async () => {
        throw new Error('user fail');
      },
    });
    const result = await beforeChange({
      data: { total: 0, user: 'u1', invoice: 'inv1', tax: 100 },
      operation: 'create',
      req,
    });
    expect(result.withholdingAmount).toBeUndefined();
  });
});

describe('Orders — beforeChange create: re-validación de cupones', () => {
  // Usa venta a crédito (con user/invoice) para saltar la barrera de pago tras aplicar el cupón
  const withCoupon = (coupon: any) =>
    setup({
      find: async ({ collection }: any) => (collection === 'cupones' ? { docs: [coupon] } : { docs: [] }),
    });
  const creditData = (couponCode: string) => ({
    total: 100,
    couponCode,
    isCredit: true,
    user: 'u1',
    invoice: 'inv1',
  });

  it('cupón porcentaje', async () => {
    const { req } = withCoupon({ id: 'c1', isActive: true, type: 'percentage', value: 10 });
    const result = await beforeChange({ data: creditData('ABC'), operation: 'create', req });
    expect(result.discountAmount).toBe(10);
  });

  it('cupón fijo', async () => {
    const { req } = withCoupon({ id: 'c1', isActive: true, type: 'fixed', value: 5 });
    const result = await beforeChange({ data: creditData('ABC'), operation: 'create', req });
    expect(result.discountAmount).toBe(5);
  });

  it('cupón referral', async () => {
    const { req } = withCoupon({
      id: 'c1',
      isActive: true,
      type: 'referral',
      referralConfig: { userDiscountPercentage: 20 },
    });
    const result = await beforeChange({ data: creditData('ABC'), operation: 'create', req });
    expect(result.discountAmount).toBe(20);
  });

  it('cupón progresivo', async () => {
    const { req } = withCoupon({
      id: 'c1',
      isActive: true,
      type: 'progressive',
      progressiveConfig: [
        { minSubtotal: 50, discountPercentage: 10 },
        { minSubtotal: 200, discountPercentage: 20 },
      ],
    });
    const result = await beforeChange({ data: creditData('ABC'), operation: 'create', req });
    expect(result.discountAmount).toBe(10);
  });

  it('cupón inactivo/expirado se descarta', async () => {
    const { req } = withCoupon({ id: 'c1', isActive: false, type: 'fixed', value: 5 });
    const result = await beforeChange({ data: creditData('ABC'), operation: 'create', req });
    expect(result.couponCode).toBeNull();
    expect(result.discountAmount).toBe(0);
  });

  it('cupón: error en find (catch)', async () => {
    const { req } = setup({
      find: async ({ collection }: any) => {
        if (collection === 'cupones') throw new Error('coupon fail');
        return { docs: [] };
      },
    });
    const result = await beforeChange({ data: { total: 0, couponCode: 'ABC' }, operation: 'create', req });
    expect(result.number).toBe('ORD-00001');
  });
});

describe('Orders — beforeChange create: pago y crédito', () => {
  it('crédito válido sin CxC pendiente retorna data', async () => {
    const { req } = setup({
      user: { id: 'admin', collection: 'admins' },
      find: async () => ({ docs: [] }),
      findByID: async () => ({ isTaxWithholdingAgent: false }),
    });
    const result = await beforeChange({
      data: { total: 100, isCredit: true, user: 'u1', invoice: 'inv1' },
      operation: 'create',
      req,
    });
    expect(result.number).toBe('ORD-00001');
    expect(result.totalBs).toBe(100);
  });

  it('pago bancario con referencia válida cuadra la caja', async () => {
    const { req } = setup();
    const result = await beforeChange({
      data: { total: 100, bankInfo: [{ transaction: '123456', amount: 100 }] },
      operation: 'create',
      req,
    });
    expect(result.totalBs).toBe(100);
  });

  it('efectivo USD (tasa especial) + vuelto cuadra la caja', async () => {
    const { req } = setup();
    const result = await beforeChange({
      data: {
        total: 100,
        exchangeRate: 1,
        isSpecialExchangeUsed: true,
        specialExchangeRate: 50,
        paymentCash: [{ amount: 2, currency: 'USD' }], // 2 * 50 = 100 Bs
        change: [{ amount: 0.2, currency: 'VES' }], // neto 99.8 dentro de tolerancia
      },
      operation: 'create',
      req,
    });
    expect(result.totalBs).toBe(100);
  });

  it('rechaza pago excedente', async () => {
    const { req } = setup();
    await expect(
      beforeChange({
        data: { total: 100, paymentCash: [{ amount: 200, currency: 'VES' }] },
        operation: 'create',
        req,
      })
    ).rejects.toThrow(/superior al total/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// afterChange
// ─────────────────────────────────────────────────────────────────────────────
describe('Orders — afterChange create', () => {
  beforeEach(() => (kommoIntegration.processOrder as jest.Mock).mockClear());

  it('creada por vendedor (relationTo) sin productos ni cupón', async () => {
    const { req } = setup();
    await afterChange({
      doc: { number: 'ORD-1', createdBy: { relationTo: 'vendedores', value: 'v1' } },
      req,
      operation: 'create',
    });
    expect(kommoIntegration.processOrder).toHaveBeenCalled();
  });

  it('creada por vendedor (formato poblado collection)', async () => {
    const { req } = setup();
    await afterChange({
      doc: { number: 'ORD-2', createdBy: { collection: 'vendedores' } },
      req,
      operation: 'create',
    });
    expect(kommoIntegration.processOrder).toHaveBeenCalled();
  });

  it('creada por no-vendedor y kommo falla (catch async)', async () => {
    (kommoIntegration.processOrder as jest.Mock).mockRejectedValueOnce(new Error('kommo down'));
    const { req } = setup();
    await afterChange({ doc: { number: 'ORD-3' }, req, operation: 'create' });
    await new Promise((r) => setImmediate(r));
    expect(kommoIntegration.processOrder).toHaveBeenCalled();
  });

  it('cupón referral que alcanza umbral genera cupón premio', async () => {
    const { req, payload } = setup({
      find: async ({ collection }: any) =>
        collection === 'cupones'
          ? {
              docs: [
                {
                  id: 'c1',
                  code: 'REF1',
                  usedCount: 3,
                  type: 'referral',
                  referralConfig: {
                    rewardPercentage: 10,
                    accumulatedCredit: 95,
                    creditThreshold: 100,
                    ownerId: 'owner1',
                    generatedRewardCode: null,
                  },
                },
              ],
            }
          : { docs: [] },
    });
    await afterChange({
      doc: { number: 'ORD-4', couponCode: 'ref1', total: 100 },
      req,
      operation: 'create',
    });
    expect(payload.create).toHaveBeenCalledWith(expect.objectContaining({ collection: 'cupones' }));
    expect(payload.update).toHaveBeenCalledWith(expect.objectContaining({ collection: 'cupones' }));
  });

  it('cupón referral sin alcanzar umbral solo acumula', async () => {
    const { req, payload } = setup({
      find: async ({ collection }: any) =>
        collection === 'cupones'
          ? {
              docs: [
                {
                  id: 'c1',
                  code: 'REF2',
                  type: 'referral',
                  referralConfig: { rewardPercentage: 5, accumulatedCredit: 0, creditThreshold: 1000 },
                },
              ],
            }
          : { docs: [] },
    });
    await afterChange({ doc: { number: 'ORD-5', couponCode: 'REF2', total: 100 }, req, operation: 'create' });
    expect(payload.update).toHaveBeenCalled();
  });

  it('cupón no-referral solo incrementa contador', async () => {
    const { req, payload } = setup({
      find: async ({ collection }: any) =>
        collection === 'cupones' ? { docs: [{ id: 'c1', usedCount: 1, type: 'fixed' }] } : { docs: [] },
    });
    await afterChange({ doc: { number: 'ORD-6', couponCode: 'ABC' }, req, operation: 'create' });
    expect(payload.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ usedCount: 2 }) })
    );
  });

  it('cupón: error en find (catch)', async () => {
    const { req } = setup({
      find: async ({ collection }: any) => {
        if (collection === 'cupones') throw new Error('c fail');
        return { docs: [] };
      },
    });
    await expect(
      afterChange({ doc: { number: 'ORD-7', couponCode: 'ABC' }, req, operation: 'create' })
    ).resolves.toBeUndefined();
  });

  it('Kardex: rebaja producto normal (ignora qty<=0 y sin id)', async () => {
    const { req, payload } = setup({
      findByID: async () => ({ isCombo: false, title: 'P' }),
    });
    await afterChange({
      doc: {
        number: 'ORD-8',
        products: [
          { product: 'p1', quantity: 2 },
          { product: 'p2', quantity: 0 },
          { product: null, quantity: 1 },
        ],
      },
      req,
      operation: 'create',
    });
    expect(payload.create).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'inventory-movements' })
    );
  });

  it('Kardex: rebaja componentes de combo', async () => {
    const { req, payload } = setup({
      findByID: async () => ({
        isCombo: true,
        title: 'Combo',
        comboProducts: [{ product: 'c1', quantity: 3 }, { product: null }],
      }),
    });
    await afterChange({
      doc: { number: 'ORD-9', products: [{ product: 'combo1', quantity: 2 }] },
      req,
      operation: 'create',
    });
    expect(payload.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ quantity: 6 }) })
    );
  });

  it('Kardex: error al crear movimiento lanza (rollback)', async () => {
    const { req } = setup({
      findByID: async () => ({ isCombo: false }),
      create: async ({ collection }: any) => {
        if (collection === 'inventory-movements') throw new Error('kx fail');
        return { id: 'x' };
      },
    });
    await expect(
      afterChange({
        doc: { number: 'ORD-10', products: [{ product: 'p1', quantity: 1 }] },
        req,
        operation: 'create',
      })
    ).rejects.toThrow(/Error reservando inventario/);
  });

  it('CxC: crea cuenta por cobrar en venta a crédito (vendedor relationTo)', async () => {
    const { req, payload } = setup();
    await afterChange({
      doc: {
        id: 'o1',
        number: 'ORD-11',
        isCredit: true,
        user: 'u1',
        totalBs: 100,
        total: 50,
        createdBy: { relationTo: 'vendedores', value: 'v1' },
      },
      req,
      operation: 'create',
    });
    expect(payload.create).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'cxc', data: expect.objectContaining({ vendedor: 'v1' }) })
    );
  });

  it('CxC: recalcula totalBs, vendedor poblado y user objeto', async () => {
    const { req, payload } = setup();
    await afterChange({
      doc: {
        id: 'o2',
        number: 'ORD-12',
        isCredit: true,
        user: { id: 'u2' },
        totalBs: 0,
        total: 50,
        exchangeRate: '2',
        createdBy: { collection: 'vendedores', id: 'v2' },
      },
      req,
      operation: 'create',
    });
    expect(payload.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ totalAmount: 100, customer: 'u2', vendedor: 'v2' }) })
    );
  });

  it('CxC: total 0 no crea CxC', async () => {
    const { req, payload } = setup();
    await afterChange({
      doc: { id: 'o3', number: 'ORD-13', isCredit: true, total: 0, totalBs: 0 },
      req,
      operation: 'create',
    });
    expect(payload.create).not.toHaveBeenCalledWith(expect.objectContaining({ collection: 'cxc' }));
  });

  it('Kardex con usuario en req y orden sin number (usa doc.id)', async () => {
    const { req, payload } = setup({
      user: { id: 'u1', collection: 'users' },
      findByID: async () => ({ isCombo: false, title: 'P' }),
    });
    await afterChange({
      doc: { id: 'oX', products: [{ product: 'p1', quantity: 1 }] },
      req,
      operation: 'create',
    });
    expect(payload.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ user: { relationTo: 'users', value: 'u1' } }),
      })
    );
  });

  it('Kardex combo con usuario en req y orden sin number', async () => {
    const { req, payload } = setup({
      user: { id: 'u1', collection: 'vendedores' },
      findByID: async () => ({ isCombo: true, title: 'Combo', comboProducts: [{ product: 'c1', quantity: 2 }] }),
    });
    await afterChange({
      doc: { id: 'oY', products: [{ product: 'combo1', quantity: 1 }] },
      req,
      operation: 'create',
    });
    expect(payload.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ quantity: 2 }) })
    );
  });

  it('CxC: error al crear (catch)', async () => {
    const { req } = setup({
      create: async ({ collection }: any) => {
        if (collection === 'cxc') throw new Error('cxc fail');
        return { id: 'x' };
      },
    });
    await expect(
      afterChange({
        doc: { id: 'o4', number: 'ORD-14', isCredit: true, user: 'u1', totalBs: 100 },
        req,
        operation: 'create',
      })
    ).resolves.toBeUndefined();
  });
});

describe('Orders — afterChange update (anulación)', () => {
  const cancelSetup = (over: any = {}) =>
    setup({
      findByID: async ({ collection }: any) => {
        if (collection === 'status-orders') return { name: over.statusName ?? 'Anulada' };
        if (collection === 'productos') return over.prod ?? { isCombo: false };
        return null;
      },
      find: async ({ collection }: any) =>
        collection === 'cxc' ? over.cxc ?? { docs: [{ id: 'cxc1', status: 'open' }] } : { docs: [] },
      ...over.overrides,
    });

  it('anula: revierte producto normal y cancela CxC', async () => {
    const { req, payload } = cancelSetup();
    await afterChange({
      doc: {
        id: 'o1',
        number: 'ORD-1',
        status: 's2',
        products: [
          { product: 'p1', quantity: 2 },
          { product: 'x', quantity: 0 },
          { product: null, quantity: 1 },
        ],
      },
      previousDoc: { status: 's1' },
      operation: 'update',
      req,
    });
    expect(payload.update).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'cxc', data: expect.objectContaining({ status: 'cancelled' }) })
    );
    expect(payload.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ type: 'in', concept: 'cancellation' }) })
    );
  });

  it('anula: revierte componentes de combo (status como objeto)', async () => {
    const { req, payload } = cancelSetup({
      prod: { isCombo: true, title: 'Combo', comboProducts: [{ product: 'c1', quantity: 2 }, { product: null, quantity: 1 }] },
    });
    await afterChange({
      doc: { id: 'o2', number: 'ORD-2', status: { id: 's2' }, products: [{ product: 'combo1', quantity: 3 }] },
      previousDoc: { status: { id: 's1' } },
      operation: 'update',
      req,
    });
    expect(payload.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ quantity: 6 }) })
    );
  });

  it('sin cambio de estado no hace nada', async () => {
    const { req, payload } = cancelSetup();
    await afterChange({
      doc: { id: 'o3', status: 's1', products: [{ product: 'p1', quantity: 1 }] },
      previousDoc: { status: 's1' },
      operation: 'update',
      req,
    });
    expect(payload.create).not.toHaveBeenCalled();
  });

  it('estado no de anulación no revierte', async () => {
    const { req, payload } = cancelSetup({ statusName: 'Pendiente' });
    await afterChange({
      doc: { id: 'o4', status: 's2', products: [{ product: 'p1', quantity: 1 }] },
      previousDoc: { status: 's1' },
      operation: 'update',
      req,
    });
    expect(payload.create).not.toHaveBeenCalled();
  });

  it('CxC ya cancelada no se re-actualiza', async () => {
    const { req, payload } = cancelSetup({ cxc: { docs: [{ id: 'cxc1', status: 'cancelled' }] } });
    await afterChange({
      doc: { id: 'o5', status: 's2', products: [] },
      previousDoc: { status: 's1' },
      operation: 'update',
      req,
    });
    expect(payload.update).not.toHaveBeenCalled();
  });

  it('error al anular CxC (catch) no detiene reversión', async () => {
    const { req, payload } = setup({
      findByID: async ({ collection }: any) =>
        collection === 'status-orders' ? { name: 'Cancelada' } : { isCombo: false },
      find: async ({ collection }: any) => {
        if (collection === 'cxc') throw new Error('cxc fail');
        return { docs: [] };
      },
    });
    await afterChange({
      doc: { id: 'o6', status: 's2', products: [{ product: 'p1', quantity: 1 }] },
      previousDoc: { status: 's1' },
      operation: 'update',
      req,
    });
    expect(payload.create).toHaveBeenCalled();
  });

  it('error al revertir inventario lanza', async () => {
    const { req } = setup({
      findByID: async ({ collection }: any) =>
        collection === 'status-orders' ? { name: 'Anulada' } : { isCombo: false },
      find: async () => ({ docs: [] }),
      create: async ({ collection }: any) => {
        if (collection === 'inventory-movements') throw new Error('rev fail');
        return { id: 'x' };
      },
    });
    await expect(
      afterChange({
        doc: { id: 'o7', status: 's2', products: [{ product: 'p1', quantity: 1 }] },
        previousDoc: { status: 's1' },
        operation: 'update',
        req,
      })
    ).rejects.toThrow(/Error revirtiendo inventario/);
  });

  it('update sin status no entra a la rama', async () => {
    const { req, payload } = setup();
    await afterChange({ doc: { id: 'o8' }, previousDoc: {}, operation: 'update', req });
    expect(payload.findByID).not.toHaveBeenCalled();
  });

  it('idempotencia: si el inventario ya fue repuesto (flag) la anulación no duplica la reposición', async () => {
    const { req, payload } = cancelSetup({ overrides: { revertClaimOk: false } });
    await afterChange({
      doc: { id: 'o9', number: 'ORD-9', status: 's2', products: [{ product: 'p1', quantity: 2 }] },
      previousDoc: { status: 's1' },
      operation: 'update',
      req,
    });
    // La CxC se anula igual (tiene su propio guard), pero NO se crean movimientos
    expect(payload.create).not.toHaveBeenCalled();
  });

  it('si la reversión falla se libera el lock para permitir reintento', async () => {
    const { req, ordersModel } = setup({
      findByID: async ({ collection }: any) =>
        collection === 'status-orders' ? { name: 'Anulada' } : { isCombo: false },
      find: async () => ({ docs: [] }),
      create: async ({ collection }: any) => {
        if (collection === 'inventory-movements') throw new Error('rev fail');
        return { id: 'x' };
      },
    });
    await expect(
      afterChange({
        doc: { id: 'o10', status: 's2', products: [{ product: 'p1', quantity: 1 }] },
        previousDoc: { status: 's1' },
        operation: 'update',
        req,
      })
    ).rejects.toThrow(/Error revirtiendo inventario/);
    expect(ordersModel.updateOne).toHaveBeenCalledWith({ _id: 'o10' }, { $set: { inventoryReverted: false } });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// beforeDelete
// ─────────────────────────────────────────────────────────────────────────────
describe('Orders — beforeDelete', () => {
  it('revierte inventario de producto normal (ignora qty<=0)', async () => {
    const { req, payload } = setup({
      findByID: async ({ collection }: any) =>
        collection === 'ordenes'
          ? {
              number: 'ORD-1',
              products: [
                { product: 'p1', quantity: '2' },
                { product: 'p2', quantity: '0' },
                { product: null, quantity: '1' },
              ],
            }
          : { isCombo: false },
    });
    await beforeDelete({ id: 'o1', req });
    expect(payload.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ type: 'in', quantity: 2 }) })
    );
  });

  it('revierte componentes de combo (product como array)', async () => {
    const { req, payload } = setup({
      findByID: async ({ collection }: any) =>
        collection === 'ordenes'
          ? { number: 'ORD-2', products: [{ product: ['combo1'], quantity: '1' }] }
          : { isCombo: true, title: 'Combo', comboProducts: [{ product: 'c1', quantity: 4 }, { product: null, quantity: 1 }] },
    });
    await beforeDelete({ id: 'o2', req });
    expect(payload.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ quantity: 4 }) })
    );
  });

  it('revierte con usuario en req y orden sin number (usa id)', async () => {
    const { req, payload } = setup({
      user: { id: 'u1', collection: 'vendedores' },
      findByID: async ({ collection }: any) =>
        collection === 'ordenes'
          ? { products: [{ product: 'p1', quantity: '1' }] }
          : { isCombo: false },
    });
    await beforeDelete({ id: 'oZ', req });
    expect(payload.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ user: { relationTo: 'vendedores', value: 'u1' } }),
      })
    );
  });

  it('revierte combo con usuario en req y orden sin number', async () => {
    const { req, payload } = setup({
      user: { id: 'u1', collection: 'users' },
      findByID: async ({ collection }: any) =>
        collection === 'ordenes'
          ? { products: [{ product: ['combo1'], quantity: '1' }] }
          : { isCombo: true, title: 'Combo', comboProducts: [{ product: 'c1', quantity: 3 }] },
    });
    await beforeDelete({ id: 'oW', req });
    expect(payload.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ quantity: 3 }) })
    );
  });

  it('orden sin productos retorna sin error', async () => {
    const { req, payload } = setup({
      findByID: async () => ({ number: 'ORD-3', products: null }),
    });
    await beforeDelete({ id: 'o3', req });
    expect(payload.create).not.toHaveBeenCalled();
  });

  it('error por producto individual (catch) continúa', async () => {
    const { req } = setup({
      findByID: async ({ collection }: any) => {
        if (collection === 'ordenes') return { number: 'ORD-4', products: [{ product: 'p1', quantity: '1' }] };
        throw new Error('prod fail');
      },
    });
    await expect(beforeDelete({ id: 'o4', req })).resolves.toBeUndefined();
  });

  it('error al obtener la orden lanza y bloquea la eliminación', async () => {
    const { req } = setup({
      findByID: async () => {
        throw new Error('order fail');
      },
    });
    await expect(beforeDelete({ id: 'o5', req })).rejects.toThrow(/No se pudo eliminar la orden/);
  });

  it('idempotencia: orden ya anulada (flag) se elimina SIN duplicar la reposición', async () => {
    const { req, payload } = setup({
      revertClaimOk: false, // el flag inventoryReverted ya estaba en true
      findByID: async ({ collection }: any) =>
        collection === 'ordenes'
          ? { number: 'ORD-6', products: [{ product: 'p1', quantity: '2' }] }
          : { isCombo: false },
    });
    await beforeDelete({ id: 'o6', req });
    expect(payload.create).not.toHaveBeenCalled();
  });

  it('cinturón legacy: si ya existe reposición en Kardex (posterior a la orden) no vuelve a reponer', async () => {
    const createdAt = '2026-01-01T00:00:00.000Z';
    const { req, payload, movementsModel } = setup({
      previousReversal: { id: 'mv-old' },
      findByID: async ({ collection }: any) =>
        collection === 'ordenes'
          ? { number: 'ORD-7', createdAt, products: [{ product: 'p1', quantity: '2' }] }
          : { isCombo: false },
    });
    await beforeDelete({ id: 'o7', req });
    // Acotado por fecha: los números de orden se reutilizan tras eliminaciones
    expect(movementsModel.findOne).toHaveBeenCalledWith({
      type: 'in',
      concept: 'cancellation',
      referenceDocument: { $in: ['Anulación Orden: ORD-7', 'Eliminación Orden: ORD-7'] },
      createdAt: { $gte: new Date(createdAt) },
    });
    expect(payload.create).not.toHaveBeenCalled();
  });

  it('si la eliminación falla tras reclamar el lock, lo libera para reintento', async () => {
    const { req, ordersModel, movementsModel } = setup({
      findByID: async ({ collection }: any) =>
        collection === 'ordenes'
          ? { number: 'ORD-8', products: [{ product: 'p1', quantity: '2' }] }
          : { isCombo: false },
    });
    movementsModel.findOne.mockRejectedValue(new Error('kardex caído')); // falla DESPUÉS del claim
    await expect(beforeDelete({ id: 'o8', req })).rejects.toThrow(/No se pudo eliminar la orden/);
    expect(ordersModel.updateOne).toHaveBeenCalledWith({ _id: 'o8' }, { $set: { inventoryReverted: false } });
  });

  it('si falla ANTES de reclamar el lock, NO lo libera (no pisa un flag ajeno)', async () => {
    const { req, ordersModel } = setup({
      findByID: async () => {
        throw new Error('order fail');
      },
    });
    await expect(beforeDelete({ id: 'o9', req })).rejects.toThrow(/No se pudo eliminar la orden/);
    expect(ordersModel.updateOne).not.toHaveBeenCalled();
  });

  it('si además falla el unlock, igual propaga el error original (delete y anulación)', async () => {
    // beforeDelete: falla tras el claim y el unlock también falla
    const del = setup({
      findByID: async ({ collection }: any) =>
        collection === 'ordenes'
          ? { number: 'ORD-10', products: [{ product: 'p1', quantity: '2' }] }
          : { isCombo: false },
    });
    del.movementsModel.findOne.mockRejectedValue(new Error('kardex caído'));
    del.ordersModel.updateOne.mockRejectedValue(new Error('unlock caído'));
    await expect(beforeDelete({ id: 'o10', req: del.req })).rejects.toThrow(/No se pudo eliminar la orden/);

    // anulación: reversión falla y el unlock también
    const cancel = setup({
      findByID: async ({ collection }: any) =>
        collection === 'status-orders' ? { name: 'Anulada' } : { isCombo: false },
      find: async () => ({ docs: [] }),
      create: async ({ collection }: any) => {
        if (collection === 'inventory-movements') throw new Error('rev fail');
        return { id: 'x' };
      },
    });
    cancel.ordersModel.updateOne.mockRejectedValue(new Error('unlock caído'));
    await expect(
      afterChange({
        doc: { id: 'o11', status: 's2', products: [{ product: 'p1', quantity: 1 }] },
        previousDoc: { status: 's1' },
        operation: 'update',
        req: cancel.req,
      })
    ).rejects.toThrow(/Error revirtiendo inventario/);
  });

  it('campo inventoryReverted no es editable ni creable por el cliente', () => {
    const field = (Orders as any).fields.find((f: any) => f.name === 'inventoryReverted');
    expect(field.access.update()).toBe(false);
    expect(field.access.create()).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// afterRead — ramas restantes
// ─────────────────────────────────────────────────────────────────────────────
describe('Orders — afterRead ramas extra', () => {
  it('producto como array de IDs se puebla', async () => {
    const payload = makeMockPayload();
    payload.findByID.mockResolvedValue({ id: 'p1', title: 'Full' });
    const req = { headers: { referer: 'http://shop' }, payload };
    const result = await afterRead({ doc: { products: [{ product: ['p1'] }] }, req });
    expect(result.products[0].product[0].title).toBe('Full');
  });

  it('producto array con ref sin id devuelve el ref y avisa', async () => {
    const payload = makeMockPayload();
    const req = { headers: { referer: 'http://shop' }, payload };
    const result = await afterRead({ doc: { products: [{ product: [{ nope: 1 }] }] }, req });
    expect(result.products[0].product[0]).toEqual({ nope: 1 });
  });

  it('producto array con ref nulo (extractProductId null)', async () => {
    const payload = makeMockPayload();
    const req = { headers: { referer: 'http://shop' }, payload };
    const result = await afterRead({ doc: { products: [{ product: [null] }] }, req });
    expect(result.products[0].product[0]).toBeNull();
  });

  it('producto objeto con id string (sin rubro) se puebla', async () => {
    const payload = makeMockPayload();
    payload.findByID.mockResolvedValue({ id: 'p1', title: 'PorIdString' });
    const req = { headers: { referer: 'http://shop' }, payload };
    const result = await afterRead({ doc: { products: [{ product: { id: 'p1' } }] }, req });
    expect(result.products[0].product.title).toBe('PorIdString');
  });

  it('producto objeto con _id numérico se puebla', async () => {
    const payload = makeMockPayload();
    payload.findByID.mockResolvedValue({ id: '123', title: 'PorIdNum' });
    const req = { headers: { referer: 'http://shop' }, payload };
    const result = await afterRead({ doc: { products: [{ product: { _id: 123 } }] }, req });
    expect(result.products[0].product.title).toBe('PorIdNum');
  });

  it('producto objeto con _id string se puebla', async () => {
    const payload = makeMockPayload();
    payload.findByID.mockResolvedValue({ id: 'm1', title: 'PorIdStr' });
    const req = { headers: { referer: 'http://shop' }, payload };
    const result = await afterRead({ doc: { products: [{ product: { _id: 'm1' } }] }, req });
    expect(result.products[0].product.title).toBe('PorIdStr');
  });

  it('producto array con error en findByID devuelve el ref', async () => {
    const payload = makeMockPayload();
    payload.findByID.mockRejectedValue(new Error('boom'));
    const req = { headers: { referer: 'http://shop' }, payload };
    const result = await afterRead({ doc: { products: [{ product: ['p1'] }] }, req });
    expect(result.products[0].product[0]).toBe('p1');
  });

  it('producto objeto ya poblado con rubro no se re-puebla', async () => {
    const payload = makeMockPayload();
    const req = { headers: { referer: 'http://shop' }, payload };
    const item = { product: { id: 'p1', rubro: 'viveres' } };
    const result = await afterRead({ doc: { products: [item] }, req });
    expect(result.products[0]).toBe(item);
    expect(payload.findByID).not.toHaveBeenCalled();
  });

  it('producto string con error en findByID devuelve el item', async () => {
    const payload = makeMockPayload();
    payload.findByID.mockRejectedValue(new Error('boom'));
    const req = { headers: { referer: 'http://shop' }, payload };
    const item = { product: 'p1', quantity: '1' };
    const result = await afterRead({ doc: { products: [item] }, req });
    expect(result.products[0]).toBe(item);
  });

  it('producto sin id ni _id extraíble devuelve el item', async () => {
    const payload = makeMockPayload();
    const req = { headers: { referer: 'http://shop' }, payload };
    const item = { product: { title: 'sin id' } };
    const result = await afterRead({ doc: { products: [item] }, req });
    expect(result.products[0]).toBe(item);
    expect(payload.findByID).not.toHaveBeenCalled();
  });

  it('referer sin /admin (undefined headers) puebla igual', async () => {
    const payload = makeMockPayload();
    payload.findByID.mockResolvedValue({ id: 'p1', title: 'Full', rubro: 'x' });
    const result = await afterRead({ doc: { products: [{ product: 'p1' }] }, req: { payload } });
    expect(result.products[0].product.title).toBe('Full');
  });

  it('item sin campo product se devuelve tal cual', async () => {
    const payload = makeMockPayload();
    const req = { headers: { referer: 'http://shop' }, payload };
    const item = { quantity: '1' };
    const result = await afterRead({ doc: { products: [item] }, req });
    expect(result.products[0]).toBe(item);
    expect(payload.findByID).not.toHaveBeenCalled();
  });

  // extractProductId lee `_id` 2 veces (ambas falsy => productId null) y luego el bloque
  // fallback lo lee de nuevo (truthy) para poblar por _id de Mongo.
  const lateIdProduct = () => {
    let n = 0;
    return { get _id() { n += 1; return n <= 2 ? undefined : 'realid'; } };
  };

  it('producto objeto que solo resuelve _id en el fallback se puebla', async () => {
    const payload = makeMockPayload();
    payload.findByID.mockResolvedValue({ id: 'realid', title: 'PorId' });
    const req = { headers: { referer: 'http://shop' }, payload };
    const result = await afterRead({ doc: { products: [{ product: lateIdProduct(), quantity: '1' }] }, req });
    expect(result.products[0].product.title).toBe('PorId');
  });

  it('fallback por _id con error en findByID devuelve el item', async () => {
    const payload = makeMockPayload();
    payload.findByID.mockRejectedValue(new Error('boom'));
    const req = { headers: { referer: 'http://shop' }, payload };
    const item = { product: lateIdProduct(), quantity: '1' };
    const result = await afterRead({ doc: { products: [item] }, req });
    expect(result.products[0]).toBe(item);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Field hooks, access y componentes admin
// ─────────────────────────────────────────────────────────────────────────────
describe('Orders — field hooks/access/admin', () => {

  it('number: access update/create denegado', () => {
    const f = findField(Orders, 'number');
    expect(f.access.update()).toBe(false);
    expect(f.access.create()).toBe(false);
  });

  it('total: access update denegado y hook con NaN devuelve valor', () => {
    const f = findField(Orders, 'total');
    expect(f.access.update()).toBe(false);
    expect(f.hooks.beforeChange[0]({ value: 'abc' })).toBe('abc');
  });

  it('withholdingAmount: hook (num, NaN, null) y access', () => {
    const f = findField(Orders, 'withholdingAmount');
    expect(f.hooks.beforeChange[0]({ value: 1.239 })).toBe(1.24);
    expect(f.hooks.beforeChange[0]({ value: 'abc' })).toBe('abc');
    expect(f.hooks.beforeChange[0]({ value: null })).toBeNull();
    expect(f.access.update()).toBe(false);
  });

  it('tax: hook y access', () => {
    const f = findField(Orders, 'tax');
    expect(f.hooks.beforeChange[0]({ value: 2.345 })).toBe(2.35);
    expect(f.access.update()).toBe(false);
  });

  it('totalBs: hook redondea', () => {
    const f = findField(Orders, 'totalBs');
    expect(f.hooks.beforeChange[0]({ value: 5.678 })).toBe(5.68);
  });

  it('notes: access update denegado', () => {
    expect(findField(Orders, 'notes').access.update()).toBe(false);
  });

  it('guestInfo: condition solo muestra si no hay usuario', () => {
    const cond = findField(Orders, 'guestInfo').admin.condition;
    expect(cond({ user: null })).toBe(true);
    expect(cond({ user: 'u1' })).toBe(false);
  });

  it('item quantity: hook (NaN) y access', () => {
    const f = findField(Orders, 'quantity');
    expect(f.hooks.beforeChange[0]({ value: 'abc' })).toBe('abc');
    expect(f.access.update()).toBe(false);
  });

  it('item price: hook y access', () => {
    const f = findField(Orders, 'price');
    expect(f.hooks.beforeChange[0]({ value: '3.456' })).toBe('3.46');
    expect(f.access.update()).toBe(false);
  });

  it('item taxTotal: hook y access', () => {
    const f = findField(Orders, 'taxTotal');
    expect(f.hooks.beforeChange[0]({ value: 1.239 })).toBe(1.24);
    expect(f.access.update()).toBe(false);
  });

  it('item product: access update denegado', () => {
    expect(findField(Orders, 'product').access.update()).toBe(false);
  });

  it('address: validate acepta objeto y string', () => {
    const f = findField(Orders, 'address');
    expect(f.validate({ address: 'x' }, { req: {} })).toBe(true);
    expect(f.validate('addr-id', { req: {} })).toBe(true);
  });

  it('products RowLabel: distintas formas de product', () => {
    const RowLabel = findField(Orders, 'products').admin.components.RowLabel;
    expect(RowLabel({ data: { product: [{ title: 'A' }] }, index: 0 })).toBe('Producto: A');
    expect(RowLabel({ data: { product: ['B'] }, index: 0 })).toBe('Producto: B');
    expect(RowLabel({ data: { product: { title: 'C' } }, index: 1 })).toBe('Producto: C');
    expect(RowLabel({ data: { product: 'D' }, index: 2 })).toBe('Producto: D');
    expect(RowLabel({ data: {}, index: 3 })).toBe('Producto 03');
  });
});
