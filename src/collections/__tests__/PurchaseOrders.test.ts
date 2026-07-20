import PurchaseOrders from '../PurchaseOrders';
import { makeMockPayload, makeReq, getHook } from '../../__tests__/helpers';

describe('PurchaseOrders access', () => {
  const a = PurchaseOrders.access as any;
  const SA = { collection: 'admins', role: { isSuperAdmin: true } };
  it('read/create/update requieren permiso', async () => {
    expect(await a.read({ req: { user: SA } })).toBe(true);
    expect(await a.read({ req: { user: null } })).toBe(false);
    expect(await a.create({ req: { user: SA } })).toBe(true);
    expect(await a.update({ req: { user: null } })).toBe(false);
  });
  it('delete solo admins', async () => {
    expect(await a.delete({ req: { user: SA } })).toBe(true);
    expect(await a.delete({ req: { user: { collection: 'users' } } })).toBe(false);
    expect(await a.delete({ req: { user: null } })).toBeFalsy();
  });
  it('admin.hidden segun menuVisibility', () => {
    const h = (PurchaseOrders.admin as any).hidden;
    expect(h({ user: { collection: 'admins', role: { menuVisibility: { showPurchasing: false } } } })).toBe(true);
    expect(h({ user: { collection: 'admins', role: { menuVisibility: { showPurchasing: true } } } })).toBe(false);
  });
});

describe('PurchaseOrders afterRead — searchTitle fallback', () => {
  const afterRead = getHook(PurchaseOrders, 'afterRead');

  it('respeta searchTitle existente', async () => {
    const payload = makeMockPayload();
    const doc = await afterRead({ doc: { searchTitle: 'YA', poNumber: 'OC-1' }, req: makeReq(payload) });
    expect(doc.searchTitle).toBe('YA');
    expect(payload.findByID).not.toHaveBeenCalled();
  });

  it('arma searchTitle desde el proveedor', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ name: 'ACME' }) });
    const doc = await afterRead({ doc: { poNumber: 'OC-9', supplier: 's1' }, req: makeReq(payload) });
    expect(doc.searchTitle).toBe('OC-9 - ACME');
  });

  it('proveedor objeto poblado', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ name: 'ACME' }) });
    const doc = await afterRead({ doc: { poNumber: 'OC-9', supplier: { id: 's1' } }, req: makeReq(payload) });
    expect(payload.findByID).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }));
    expect(doc.searchTitle).toBe('OC-9 - ACME');
  });

  it('cae al poNumber si findByID lanza', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockRejectedValue(new Error('x')) });
    const doc = await afterRead({ doc: { poNumber: 'OC-7', supplier: 's1' }, req: makeReq(payload) });
    expect(doc.searchTitle).toBe('OC-7');
  });

  it('sin poNumber usa texto por defecto', async () => {
    const payload = makeMockPayload();
    const doc = await afterRead({ doc: {}, req: makeReq(payload) });
    expect(doc.searchTitle).toBe('O.C. sin número');
  });
});

describe('PurchaseOrders beforeValidate', () => {
  const beforeValidate = getHook(PurchaseOrders, 'beforeValidate');

  it('data nula pasa sin tocar', async () => {
    const payload = makeMockPayload();
    await expect(beforeValidate({ data: null, req: makeReq(payload), operation: 'create' })).resolves.toBeNull();
  });

  it('autogenera poNumber OC-0001 cuando no hay previos', async () => {
    const payload = makeMockPayload();
    const data: any = {};
    await beforeValidate({ data, req: makeReq(payload), operation: 'create' });
    expect(data.poNumber).toBe('OC-0001');
  });

  it('autogenera el siguiente correlativo', async () => {
    const payload = makeMockPayload({
      find: jest.fn().mockResolvedValue({ docs: [{ poNumber: 'OC-0005' }, { poNumber: 'OC-0010' }, { poNumber: 'basura' }] }),
    });
    const data: any = {};
    await beforeValidate({ data, req: makeReq(payload), operation: 'create' });
    expect(data.poNumber).toBe('OC-0011');
  });

  it('rechaza proveedor inexistente', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue(null) });
    await expect(
      beforeValidate({ data: { poNumber: 'OC-1', supplier: 's1' }, req: makeReq(payload), operation: 'update' })
    ).rejects.toThrow('El proveedor seleccionado ya no existe');
  });

  it('rechaza cantidad <= 0', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ id: 'x' }) });
    await expect(
      beforeValidate({
        data: { poNumber: 'OC-1', items: [{ product: 'p1', quantity: 0, estimatedCost: 5 }] },
        req: makeReq(payload),
        operation: 'update',
      })
    ).rejects.toThrow('La cantidad pedida debe ser mayor a 0');
  });

  it('rechaza costo estimado <= 0', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ id: 'x' }) });
    await expect(
      beforeValidate({
        data: { poNumber: 'OC-1', items: [{ product: 'p1', quantity: 2, estimatedCost: 0 }] },
        req: makeReq(payload),
        operation: 'update',
      })
    ).rejects.toThrow('El costo estimado debe ser mayor a 0');
  });

  it('rechaza producto inexistente', async () => {
    const payload = makeMockPayload({
      findByID: jest.fn().mockImplementation(({ collection }: any) =>
        collection === 'proveedores' ? Promise.resolve({ id: 's1' }) : Promise.resolve(null)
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

  it('pasa con datos válidos', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ id: 'x', name: 'ACME' }) });
    const data = { poNumber: 'OC-1', supplier: 's1', items: [{ product: 'p1', quantity: 2, estimatedCost: 5 }] };
    await expect(beforeValidate({ data, req: makeReq(payload), operation: 'update' })).resolves.toBe(data);
  });
});

describe('PurchaseOrders beforeChange', () => {
  const beforeChange = getHook(PurchaseOrders, 'beforeChange');

  it('calcula totales, totalLine y pendingQuantity', async () => {
    const payload = makeMockPayload();
    const data: any = { items: [{ product: 'p1', quantity: 3, estimatedCost: 10, receivedQuantity: 1 }] };
    await beforeChange({ data, req: makeReq(payload), operation: 'create' });
    expect(data.items[0].totalLine).toBe(30);
    expect(data.items[0].pendingQuantity).toBe(2);
    expect(data.totalAmount).toBe(30);
  });

  it('genera searchTitle con proveedor encontrado', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue({ name: 'ACME' }) });
    const data: any = { poNumber: 'OC-1', supplier: 's1' };
    await beforeChange({ data, req: makeReq(payload), operation: 'create' });
    expect(data.searchTitle).toBe('OC-1 - ACME');
  });

  it('exige motivo si cambian las líneas', async () => {
    const payload = makeMockPayload();
    await expect(
      beforeChange({
        data: { items: [{ product: 'p1', quantity: 5, estimatedCost: 1 }] },
        originalDoc: { items: [{ product: 'p1', quantity: 3 }] },
        req: makeReq(payload),
        operation: 'update',
      })
    ).rejects.toThrow('Motivo de Modificación');
  });

  it('registra el historial de modificación cuando hay motivo', async () => {
    const payload = makeMockPayload();
    const data: any = {
      items: [{ product: 'p1', quantity: 5, estimatedCost: 1 }],
      reasonForChange: 'Ajuste',
    };
    await beforeChange({
      data,
      originalDoc: { items: [{ product: 'p1', quantity: 3 }] },
      req: makeReq(payload),
      operation: 'update',
    });
    expect(data.modificationHistory).toHaveLength(1);
    expect(data.modificationHistory[0].reason).toBe('Ajuste');
    expect(data.reasonForChange).toBeNull();
  });
});
