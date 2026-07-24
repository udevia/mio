import { logAudit } from '../../hooks/audit';
import { reconcileAll, startReconciliationJob, stopReconciliationJob } from '../inventory-reconciliation';

jest.mock('../../hooks/audit', () => ({ logAudit: jest.fn() }));

// Construye un payload mock con los 3 Models que usa reconcileAll.
function makePayload(opts: {
  products?: any[];
  kardexByProduct?: Record<string, any[]>;
  lotsByProduct?: Record<string, any[]>;
} = {}) {
  const products = opts.products ?? [];
  const productModel = {
    find: () => ({ limit: () => ({ lean: async () => products }) }),
  };
  const idOf = (match: any) => String((match.product.$in || [])[1] ?? (match.product.$in || [])[0]);
  const movModel = {
    aggregate: async (pipe: any[]) => opts.kardexByProduct?.[idOf(pipe[0].$match)] ?? [],
  };
  const lotsModel = {
    aggregate: async (pipe: any[]) => opts.lotsByProduct?.[idOf(pipe[0].$match)] ?? [],
  };
  return {
    logger: { info: jest.fn() },
    collections: {
      productos: { Model: productModel },
      'inventory-movements': { Model: movModel },
      'inventory-lots': { Model: lotsModel },
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 15)); // drena las promesas anidadas del scan async

describe('reconcileAll', () => {
  it('sin productos: 0 descuadres', async () => {
    const r = await reconcileAll(makePayload());
    expect(r).toEqual({ count: 0, scanned: 0, inconsistencies: [] });
  });

  it('producto consistente (bucket==kardex==lotes): sin descuadre', async () => {
    const p = { _id: 'p1', title: 'A', sku: 'S', stockMain: 10, stockReception: 0, stockShowroom: 0, stockDamaged: 0, quantity: 10 };
    const payload = makePayload({
      products: [p],
      kardexByProduct: { p1: [{ _id: 'MAIN', qty: 10 }] },
      lotsByProduct: { p1: [{ _id: 'MAIN', qty: 10 }] },
    });
    const r = await reconcileAll(payload);
    expect(r.count).toBe(0);
  });

  it('WAREHOUSE_MISMATCH: bucket != kardex', async () => {
    const p = { _id: 'p1', title: 'A', sku: 'S', stockMain: 99, quantity: 99 };
    const payload = makePayload({
      products: [p],
      kardexByProduct: { p1: [{ _id: 'MAIN', qty: 10 }] },
      lotsByProduct: { p1: [{ _id: 'MAIN', qty: 99 }] },
    });
    const r = await reconcileAll(payload);
    expect(r.count).toBe(1);
    expect(r.inconsistencies[0].type).toBe('WAREHOUSE_MISMATCH');
    expect(r.inconsistencies[0].details).toMatch(/MAIN kardex/);
  });

  it('LOT_MISMATCH con lote negativo: bucket==kardex pero lotes no', async () => {
    const p = { _id: 'p1', title: 'A', sku: 'S', stockMain: 10, quantity: 10 };
    const payload = makePayload({
      products: [p],
      kardexByProduct: { p1: [{ _id: 'MAIN', qty: 10 }] },
      lotsByProduct: { p1: [{ _id: 'MAIN', qty: -3 }] },
    });
    const r = await reconcileAll(payload);
    expect(r.count).toBe(1);
    expect(r.inconsistencies[0].type).toBe('LOT_MISMATCH');
    expect(r.inconsistencies[0].hasNegativeLot).toBe(true);
  });
});

describe('startReconciliationJob', () => {
  const OLD = process.env.RECON_ENABLED;
  afterEach(() => { stopReconciliationJob(); process.env.RECON_ENABLED = OLD; (logAudit as jest.Mock).mockClear(); });

  it('deshabilitado si RECON_ENABLED != true', async () => {
    process.env.RECON_ENABLED = 'false';
    const payload = makePayload();
    startReconciliationJob(payload);
    await flush();
    expect(payload.logger.info).toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  it('habilitado con descuadres: alerta y audita', async () => {
    process.env.RECON_ENABLED = 'true';
    const p = { _id: 'p1', title: 'A', sku: 'S', stockMain: 99, quantity: 99 };
    const payload = makePayload({
      products: [p],
      kardexByProduct: { p1: [{ _id: 'MAIN', qty: 1 }] },
      lotsByProduct: { p1: [{ _id: 'MAIN', qty: 99 }] },
    });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    startReconciliationJob(payload);
    await flush();
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ sourceOverride: 'recon_job' }));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[INVENTORY_DRIFT]'));
    // segunda llamada mientras el intervalo ya corre: no-op (guard reconInterval)
    startReconciliationJob(payload);
    warn.mockRestore();
  });

  it('habilitado sin descuadres: no audita', async () => {
    process.env.RECON_ENABLED = 'true';
    const p = { _id: 'p1', title: 'A', sku: 'S', stockMain: 10, quantity: 10 };
    const payload = makePayload({
      products: [p],
      kardexByProduct: { p1: [{ _id: 'MAIN', qty: 10 }] },
      lotsByProduct: { p1: [{ _id: 'MAIN', qty: 10 }] },
    });
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    startReconciliationJob(payload);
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
    process.env.RECON_INTERVAL = '25'; // intervalo corto para que dispare durante el test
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
    await new Promise((r) => setTimeout(r, 90)); // deja disparar el intervalo al menos una vez
    stopReconciliationJob();
    (console.log as jest.Mock).mockRestore();
    expect(scans).toBeGreaterThan(1); // corrida inicial + al menos un tick del intervalo
    delete process.env.RECON_INTERVAL;
  });
});
