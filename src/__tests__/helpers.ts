// Helpers de test compartidos: mocks de Payload/req para probar hooks de colecciones
// sin conectar a Mongo ni levantar Payload.

export type MockPayload = {
  findByID: jest.Mock;
  find: jest.Mock;
  create: jest.Mock;
  update: jest.Mock;
  collections: Record<string, any>;
};

// Modelo mock del contador de secuencia (services/sequence.ts). Devuelve seq
// incremental por clave, para que nextSequence produzca ORD-00001, OC-0001, etc.
export function makeCountersModel() {
  const seqs: Record<string, number> = {};
  return {
    findOneAndUpdate: jest.fn(async (q: any) => {
      const name = q?.name ?? 'default';
      seqs[name] = (seqs[name] || 0) + 1;
      return { name, seq: seqs[name] };
    }),
    updateOne: jest.fn().mockResolvedValue({}),
    aggregate: jest.fn().mockResolvedValue([]),
  };
}

export function makeMockPayload(overrides: Partial<MockPayload> = {}): MockPayload {
  return {
    findByID: jest.fn(),
    find: jest.fn().mockResolvedValue({ docs: [] }),
    create: jest.fn().mockResolvedValue({ id: 'created' }),
    update: jest.fn().mockResolvedValue({ id: 'updated' }),
    // 'counters' incluido por defecto y fusionado con overrides, para que cualquier
    // create que numere documentos (Orders/PurchaseOrders) funcione sin configurarlo.
    ...overrides,
    collections: { counters: { Model: makeCountersModel() }, ...(overrides.collections || {}) },
  };
}

export function makeReq(payload: MockPayload, extra: Record<string, any> = {}) {
  return {
    payload,
    user: { id: 'user1', collection: 'admins' },
    payloadAPI: 'rest',
    ...extra,
  } as any;
}

// Extrae un hook (beforeChange/beforeValidate/afterChange) de una CollectionConfig.
export function getHook(collection: any, phase: string, index = 0): any {
  const arr = collection?.hooks?.[phase];
  if (!Array.isArray(arr)) throw new Error(`No hay hooks.${phase} en la colección`);
  return arr[index];
}

// Encuentra un campo por name dentro de fields (recursivo simple, 1 nivel de array).
export function findField(collection: any, name: string): any {
  const walk = (fields: any[]): any => {
    for (const f of fields || []) {
      if (f?.name === name) return f;
      if (Array.isArray(f?.fields)) {
        const nested = walk(f.fields);
        if (nested) return nested;
      }
    }
    return undefined;
  };
  return walk(collection?.fields || []);
}
