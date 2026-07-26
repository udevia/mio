import { nextSequence, seedSequence } from '../sequence';

function makePayload(opts: { seqStart?: number; aggMax?: any[] } = {}) {
  let seq = opts.seqStart ?? 0;
  const countersModel = {
    findOneAndUpdate: jest.fn(async (_q: any, upd: any) => {
      seq += upd.$inc.seq; // simula el $inc atómico
      return { seq };
    }),
    updateOne: jest.fn().mockResolvedValue({}),
  };
  const srcModel = { aggregate: jest.fn().mockResolvedValue(opts.aggMax ?? []) };
  const payload = {
    collections: {
      counters: { Model: countersModel },
      ordenes: { Model: srcModel },
    },
  };
  return { payload, countersModel, srcModel };
}

describe('nextSequence', () => {
  it('formatea con prefijo y padding, e incrementa atómicamente', async () => {
    const { payload, countersModel } = makePayload({ seqStart: 42 });
    expect(await nextSequence(payload, 'ordenes', { prefix: 'ORD', pad: 5 })).toBe('ORD-00043');
    expect(await nextSequence(payload, 'ordenes', { prefix: 'ORD', pad: 5 })).toBe('ORD-00044');
    // Usa $inc sobre el doc de la secuencia (no "buscar última + 1")
    expect(countersModel.findOneAndUpdate).toHaveBeenCalledWith(
      { name: 'ordenes' }, { $inc: { seq: 1 } }, expect.objectContaining({ upsert: true })
    );
  });

  it('respeta el pad para números grandes (no trunca)', async () => {
    const { payload } = makePayload({ seqStart: 99999 });
    expect(await nextSequence(payload, 'ordenes', { prefix: 'ORD', pad: 5 })).toBe('ORD-100000');
  });
});

describe('seedSequence', () => {
  it('siembra el contador al máximo existente (via $max) y lo devuelve', async () => {
    const { payload, countersModel, srcModel } = makePayload({ aggMax: [{ _id: null, max: 14196 }] });
    const max = await seedSequence(payload, 'ordenes', 'ordenes', 'number');
    expect(max).toBe(14196);
    expect(srcModel.aggregate).toHaveBeenCalled();
    expect(countersModel.updateOne).toHaveBeenCalledWith(
      { name: 'ordenes' },
      expect.objectContaining({ $max: { seq: 14196 } }),
      expect.objectContaining({ upsert: true })
    );
  });

  it('sin documentos previos siembra en 0', async () => {
    const { payload } = makePayload({ aggMax: [] });
    expect(await seedSequence(payload, 'ordenes', 'ordenes', 'number')).toBe(0);
  });
});
