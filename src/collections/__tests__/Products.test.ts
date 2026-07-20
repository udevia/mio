import Products from '../Products';
import { makeMockPayload, makeReq, getHook, findField } from '../../__tests__/helpers';

const [assignDefaultImage, syncTaxRate, syncComboStock] = Products.hooks.beforeChange as any[];

describe('Products beforeChange — assignDefaultImage', () => {
  it('asigna imagen por defecto al crear sin imágenes', async () => {
    const data = await assignDefaultImage({ data: {}, operation: 'create', req: {} });
    expect(data.images).toHaveLength(1);
    expect(data.images[0].image).toBeDefined();
  });

  it('respeta imágenes existentes al crear', async () => {
    const imgs = [{ image: 'i1' }];
    const data = await assignDefaultImage({ data: { images: imgs }, operation: 'create', req: {} });
    expect(data.images).toBe(imgs);
  });

  it('no toca imágenes en update', async () => {
    const data = await assignDefaultImage({ data: {}, operation: 'update', req: {} });
    expect(data.images).toBeUndefined();
  });
});

describe('Products beforeChange — syncTaxRate', () => {
  it('copia rate del impuesto al campo tax', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ rate: 12 }) });
    const data = await syncTaxRate({ data: { taxCategory: 't1' }, req: makeReq(payload) });
    expect(data.tax).toBe(12);
  });

  it('sin taxCategory no modifica tax', async () => {
    const data = await syncTaxRate({ data: {}, req: makeReq(makeMockPayload()) });
    expect(data.tax).toBeUndefined();
  });
});

describe('Products beforeChange — syncComboStock', () => {
  it('calcula stock virtual, costo y margen del combo', async () => {
    const comp = { stockMain: 10, stockReception: 5, stockShowroom: 0, stockDamaged: 0, lastPurchaseCost: 2 };
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue(comp) });
    const data = await syncComboStock({
      data: { isCombo: true, price: 100, comboProducts: [{ product: 'c1', quantity: 2 }] },
      req: makeReq(payload),
    });
    expect(data.stockMain).toBe(5); // floor(10/2)
    expect(data.quantity).toBe(7); // 5 + floor(5/2)=2
    expect(data.lastPurchaseCost).toBe(4); // 2 * 2
    expect(data.profitMargin).toBe(2400);
  });
});

describe('Products afterRead — calculateComboStock', () => {
  const afterRead = getHook(Products, 'afterRead');
  it('calcula stock dinámico del combo al leer', async () => {
    const comp = { stockMain: 8, stockReception: 0, stockShowroom: 0, stockDamaged: 0, lastPurchaseCost: 3 };
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue(comp) });
    const doc = await afterRead({
      doc: { isCombo: true, price: 30, comboProducts: [{ product: 'c1', quantity: 1 }] },
      req: makeReq(payload, { headers: {} }),
    });
    expect(doc.stockMain).toBe(8);
    expect(doc.lastPurchaseCost).toBe(3);
  });

  it('no toca productos que no son combo', async () => {
    const doc = await afterRead({ doc: { isCombo: false, stockMain: 5 }, req: makeReq(makeMockPayload(), { headers: {} }) });
    expect(doc.stockMain).toBe(5);
  });
});

describe('Products beforeOperation — sort por defecto', () => {
  const beforeOp = getHook(Products, 'beforeOperation');
  it('fuerza sort -featured,title en reads sin sort', async () => {
    const args = await beforeOp({ args: {}, operation: 'read' });
    expect(args.sort).toBe('-featured,title');
  });

  it('respeta sort personalizado', async () => {
    const args = await beforeOp({ args: { sort: '-price' }, operation: 'read' });
    expect(args.sort).toBe('-price');
  });
});

describe('Products — field hooks y access', () => {
  it('slug reemplaza caracteres especiales y espacios', async () => {
    const hook = findField(Products, 'slug').hooks.beforeChange[0];
    expect(await hook({ value: undefined, data: { title: 'Arroz #1 / Blanco' } })).toBe('arroz--1---blanco');
  });

  it('searchTitle guarda el título en minúsculas', () => {
    const hook = findField(Products, 'searchTitle').hooks.beforeChange[0];
    expect(hook({ data: { title: 'MAYONESA' } })).toBe('mayonesa');
  });

  it('stockMain redondea a 4 decimales', () => {
    const hook = findField(Products, 'stockMain').hooks.beforeChange[0];
    expect(hook({ value: 1.234567 })).toBe(1.2346);
    expect(hook({ value: 'x' })).toBe('x');
  });

  it('access: read público, escritura por permisos', async () => {
    const { access } = Products;
    expect(await access.read({ req: {} })).toBe(true);
    expect(await access.create({ req: { user: { collection: 'admins', role: { permissions: { catalog: { create: true } } } } } })).toBe(true);
    expect(await access.update({ req: { user: { collection: 'admins', role: { permissions: {} } } } })).toBe(false);
  });
});
