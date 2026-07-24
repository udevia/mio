import TransformationOrders from '../TransformationOrders';
import { makeMockPayload, makeReq, getHook } from '../../__tests__/helpers';

describe('TransformationOrders — access', () => {
  const acc = TransformationOrders.access as any;
  const SA = { collection: 'admins', role: { isSuperAdmin: true } };
  it('read/create/update requieren permiso; delete solo admins', async () => {
    expect(await acc.read({ req: { user: SA } })).toBe(true);
    expect(await acc.create({ req: { user: null } })).toBe(false);
    expect(await acc.update({ req: { user: SA } })).toBe(true);
    expect(await acc.delete({ req: { user: SA } })).toBe(true);
    expect(await acc.delete({ req: { user: { collection: 'supervisores' } } })).toBe(false);
  });
});

describe('TransformationOrders — beforeChange (guards H-01 / H-02)', () => {
  const beforeChange = getHook(TransformationOrders, 'beforeChange');

  it('H-01: no permite crear directamente como completed', () => {
    expect(() =>
      beforeChange({ data: { status: 'completed' }, originalDoc: null, operation: 'create', req: makeReq(makeMockPayload()) })
    ).toThrow('Bloqueo de Seguridad (H-01)');
  });

  it('H-02: bloquea marcar completed a mano vía REST/Admin', () => {
    const req = makeReq(makeMockPayload(), { payloadAPI: 'rest' });
    expect(() =>
      beforeChange({ data: { status: 'completed' }, originalDoc: { status: 'pending' }, operation: 'update', req })
    ).toThrow('Bloqueo de Seguridad (H-02)');
  });

  it('permite completar vía Local API interna (payloadAPI: local)', () => {
    const req = makeReq(makeMockPayload(), { payloadAPI: 'local' });
    const out = beforeChange({ data: { status: 'completed' }, originalDoc: { status: 'pending' }, operation: 'update', req });
    expect(out.status).toBe('completed');
  });

  it('permite si ya estaba completed (no re-bloquea)', () => {
    const req = makeReq(makeMockPayload(), { payloadAPI: 'rest' });
    const out = beforeChange({ data: { status: 'completed' }, originalDoc: { status: 'completed' }, operation: 'update', req });
    expect(out.status).toBe('completed');
  });

  it('permite crear/actualizar en estado pending', () => {
    const req = makeReq(makeMockPayload(), { payloadAPI: 'rest' });
    expect(beforeChange({ data: { status: 'pending' }, originalDoc: null, operation: 'create', req }).status).toBe('pending');
    expect(beforeChange({ data: { status: 'cancelled' }, originalDoc: { status: 'pending' }, operation: 'update', req }).status).toBe('cancelled');
  });
});

describe('TransformationOrders — H-03 (lock processing)', () => {
  const beforeChange = (TransformationOrders as any).hooks.beforeChange[0];

  it('bloquea poner o quitar "processing" a mano (REST/UI)', () => {
    const req = makeReq(makeMockPayload(), { payloadAPI: 'rest' });
    expect(() =>
      beforeChange({ data: { status: 'processing' }, originalDoc: { status: 'pending' }, operation: 'update', req })
    ).toThrow('H-03');
    expect(() =>
      beforeChange({ data: { status: 'pending' }, originalDoc: { status: 'processing' }, operation: 'update', req })
    ).toThrow('H-03');
  });

  it('permite transiciones de processing vía Local API (el propio /execute)', () => {
    const req = makeReq(makeMockPayload(), { payloadAPI: 'local' });
    const out = beforeChange({ data: { status: 'completed' }, originalDoc: { status: 'processing' }, operation: 'update', req });
    expect(out.status).toBe('completed');
  });
});
