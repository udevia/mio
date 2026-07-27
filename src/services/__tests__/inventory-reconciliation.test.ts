import { logAudit } from '../../hooks/audit';
import { reconcileAll, startReconciliationJob, stopReconciliationJob } from '../inventory-reconciliation';

jest.mock('../../hooks/audit', () => ({ logAudit: jest.fn() }));

// Mock de los 3 Models con la firma que usa reconcileAll (batch):
//  - productos.find(q, proj).limit(n).lean()
//  - inventory-movements.aggregate(...) / inventory-lots.aggregate(...) → [{_id:{p,w}, qty}]
function makePayload(opts: { products?: any[]; kardex?: any[]; lots?: any[] } = {}) {
  const productModel = {
    find: () => ({ limit: () => ({ lean: async () => opts.products ?? [] }) }),
  };
  const movModel = { aggregate: jest.fn().mockResolvedValue(opts.kardex ?? []) };
  const lotsModel = { aggregate: jest.fn().mockResolvedValue(opts.lots ?? []) };
  const payload = {
    logger: { info: jest.fn() },
    collections: {
      productos: { Model: productModel },
      'inventory-movements': { Model: movModel },
      'inventory-lots': { Model: lotsModel },
    },
  };
  return { payload, movModel, lotsModel };
}

const g = (p: string, w: string, qty: number) => ({ _id: { p, w }, qty });
const flush = () => new Promise((r) => setTimeout(r, 15));

describe('reconcileAll (batch)', () => {
  it('sin productos: 0 descuadres', async () => {
    const r = await reconcileAll(makePayload().payload as any);
    expect(r).toEqual({ count: 0, scanned: 0, inconsistencies: [] });
  });

  it('producto consistente (bucket==kardex==lotes): sin descuadre', async () => {
    const { payload } = makePayload({
      products: [{ _id: 'p1', title: 'A', sku: 'S', stockMain: 10, quantity: 10 }],
      kardex: [g('p1', 'MAIN', 10)],
      lots: [g('p1', 'MAIN', 10)],
    });
    expect((await reconcileAll(payload as any)).count).toBe(0);
  });

  it('WAREHOUSE_MISMATCH: bucket != kardex', async () => {
    const { payload } = makePayload({
      products: [{ _id: 'p1', title: 'A', sku: 'S', stockMain: 99, quantity: 99 }],
      kardex: [g('p1', 'MAIN', 10)],
      lots: [g('p1', 'MAIN', 99)],
    });
    const r = await reconcileAll(payload as any);
    expect(r.count).toBe(1);
    expect(r.inconsistencies[0].type).toBe('WAREHOUSE_MISMATCH');
    expect(r.inconsistencies[0].masterData.MAIN).toBe(99);
    expect(r.inconsistencies[0].kardexData.MAIN).toBe(10);
  });

  it('LOT_MISMATCH con lote negativo: bucket==kardex pero lotes no', async () => {
    const { payload } = makePayload({
      products: [{ _id: 'p1', title: 'A', sku: 'S', stockMain: 10, quantity: 10 }],
      kardex: [g('p1', 'MAIN', 10)],
      lots: [g('p1', 'MAIN', -3)],
    });
    const r = await reconcileAll(payload as any);
    expect(r.count).toBe(1);
    expect(r.inconsistencies[0].type).toBe('LOT_MISMATCH');
    expect(r.inconsistencies[0].hasNegativeLot).toBe(true);
    expect(r.inconsistencies[0].lotData.MAIN).toBe(-3);
  });

  it('solo 2 aggregations totales sin importar el número de productos (batch)', async () => {
    const { payload, movModel, lotsModel } = makePayload({
      products: [
        { _id: 'p1', title: 'A', sku: 'A', stockMain: 5, quantity: 5 },
        { _id: 'p2', title: 'B', sku: 'B', stockMain: 8, quantity: 8 },
      ],
      kardex: [g('p1', 'MAIN', 5), g('p2', 'MAIN', 8)],
      lots: [g('p1', 'MAIN', 5), g('p2', 'MAIN', 8)],
    });
    await reconcileAll(payload as any);
    expect(movModel.aggregate).toHaveBeenCalledTimes(1);
    expect(lotsModel.aggregate).toHaveBeenCalledTimes(1);
  });
});

describe('startReconciliationJob', () => {
  const OLD = process.env.RECON_ENABLED;
  afterEach(() => { stopReconciliationJob(); process.env.RECON_ENABLED = OLD; (logAudit as jest.Mock).mockClear(); });

  it('deshabilitado si RECON_ENABLED != true', async () => {
    process.env.RECON_ENABLED = 'false';
    const { payload } = makePayload();
    startReconciliationJob(payload as any);
    await flush();
    expect(payload.logger.info).toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  it('habilitado con descuadres: alerta y audita', async () => {
    process.env.RECON_ENABLED = 'true';
    const { payload } = makePayload({
      products: [{ _id: 'p1', title: 'A', sku: 'S', stockMain: 99, quantity: 99 }],
      kardex: [g('p1', 'MAIN', 1)],
      lots: [g('p1', 'MAIN', 99)],
    });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    startReconciliationJob(payload as any);
    await flush();
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ sourceOverride: 'recon_job' }));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[INVENTORY_DRIFT]'));
    startReconciliationJob(payload as any); // 2ª llamada: no-op (guard reconInterval)
    warn.mockRestore();
  });

  it('habilitado sin descuadres: no audita', async () => {
    process.env.RECON_ENABLED = 'true';
    const { payload } = makePayload({
      products: [{ _id: 'p1', title: 'A', sku: 'S', stockMain: 10, quantity: 10 }],
      kardex: [g('p1', 'MAIN', 10)],
      lots: [g('p1', 'MAIN', 10)],
    });
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    startReconciliationJob(payload as any);
    await flush();
    expect(logAudit).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it('captura errores del scan sin romper', async () => {
    process.env.RECON_ENABLED = 'true';
    const payload: any = { collections: { productos: { Model: { find: () => { throw new Error('boom'); } } } } };
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    startReconciliationJob(payload);
    await flush();
    expect(err).toHaveBeenCalledWith(expect.stringContaining('[Reconciliación]'), expect.anything());
    err.mockRestore();
  });

  it('el intervalo vuelve a ejecutar el scan (callback recurrente)', async () => {
    process.env.RECON_ENABLED = 'true';
    process.env.RECON_INTERVAL = '25';
    let scans = 0;
    const payload: any = {
      collections: {
        productos: { Model: { find: () => ({ limit: () => ({ lean: async () => { scans++; return []; } }) }) } },
        'inventory-movements': { Model: { aggregate: async () => [] } },
        'inventory-lots': { Model: { aggregate: async () => [] } },
      },
    };
    jest.spyOn(console, 'log').mockImplementation(() => {});
    startReconciliationJob(payload);
    await new Promise((r) => setTimeout(r, 90));
    stopReconciliationJob();
    (console.log as jest.Mock).mockRestore();
    expect(scans).toBeGreaterThan(1);
    delete process.env.RECON_INTERVAL;
  });
});
