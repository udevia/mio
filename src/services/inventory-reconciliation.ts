import { logAudit } from '../hooks/audit';

// Reconciliación de inventario: reconstruye el stock esperado de cada producto
// desde el Kardex (movimientos) y desde los lotes, y lo compara con los buckets
// del maestro. Es la red de seguridad final: detecta CUALQUIER divergencia
// (bucket≠kardex, bucket≠lotes, lotes negativos) sin importar su causa.
//
// Lo usan: el endpoint /api/inventory-fix/scan (pantalla, on-demand) y el cron
// nocturno startReconciliationJob (detección + alerta desatendida).

const round4 = (n: number) => Math.round((Number(n) || 0) * 10000) / 10000;

export interface Inconsistency {
  id: string;
  title: string;
  sku: string;
  type: 'WAREHOUSE_MISMATCH' | 'LOT_MISMATCH';
  details: string;
  masterData: Record<string, number>;
  kardexData: Record<string, number>;
  lotData: Record<string, number>;
  hasNegativeLot: boolean;
}

export async function reconcileAll(payload: any, opts: { limit?: number } = {}): Promise<{ count: number; scanned: number; inconsistencies: Inconsistency[] }> {
  const productModel = payload.collections['productos'].Model;
  const movModel = payload.collections['inventory-movements'].Model;
  const lotsModel = payload.collections['inventory-lots'].Model;

  const products = await productModel.find({ isCombo: { $ne: true } }, { stockMain: 1, stockReception: 1, stockShowroom: 1, stockDamaged: 1, quantity: 1, title: 1, sku: 1 }).limit(opts.limit || 100000).lean();

  const inconsistencies: Inconsistency[] = [];
  const F = ['MAIN', 'RECEPTION', 'SHOWROOM', 'DAMAGED'] as const;
  const bucketField: Record<string, string> = { MAIN: 'stockMain', RECEPTION: 'stockReception', SHOWROOM: 'stockShowroom', DAMAGED: 'stockDamaged' };

  for (const p of products) {
    const pid = String(p._id);

    // Stock esperado desde el Kardex (quantity viene con signo)
    const kardexAgg = await movModel.aggregate([
      { $match: { product: { $in: [p._id, pid] } } },
      { $group: { _id: '$warehouse', qty: { $sum: '$quantity' } } },
    ]);
    const kardex: Record<string, number> = { MAIN: 0, RECEPTION: 0, SHOWROOM: 0, DAMAGED: 0 };
    for (const g of kardexAgg) kardex[g._id || 'MAIN'] = round4(g.qty);

    // Stock desde los lotes
    const lotAgg = await lotsModel.aggregate([
      { $match: { product: { $in: [p._id, pid] } } },
      { $group: { _id: '$warehouse', qty: { $sum: '$quantity' } } },
    ]);
    const lots: Record<string, number> = { MAIN: 0, RECEPTION: 0, SHOWROOM: 0, DAMAGED: 0 };
    for (const g of lotAgg) lots[g._id || 'MAIN'] = round4(g.qty);
    const hasNegativeLot = lotAgg.some((g: any) => Number(g.qty) < 0);

    const master: Record<string, number> = {};
    for (const wh of F) master[wh] = round4(p[bucketField[wh]] || 0);

    const kardexDiffs: string[] = [];
    const lotDiffs: string[] = [];
    for (const wh of F) {
      if (kardex[wh] !== master[wh]) kardexDiffs.push(`${wh} kardex: ${master[wh]} != ${kardex[wh]}`);
      if (lots[wh] !== master[wh]) lotDiffs.push(`${wh} lotes: ${master[wh]} != ${lots[wh]}`);
    }

    if (kardexDiffs.length || lotDiffs.length) {
      inconsistencies.push({
        id: pid,
        title: p.title,
        sku: p.sku,
        type: kardexDiffs.length ? 'WAREHOUSE_MISMATCH' : 'LOT_MISMATCH',
        details: [...kardexDiffs, ...lotDiffs].join(' | '),
        masterData: master,
        kardexData: kardex,
        lotData: lots,
        hasNegativeLot,
      });
    }
  }

  return { count: inconsistencies.length, scanned: products.length, inconsistencies };
}

let reconInterval: NodeJS.Timeout | null = null;

// Cron nocturno de reconciliación. Env-gated (RECON_ENABLED). Solo DETECTA y alerta;
// la corrección es manual desde la pantalla (o el endpoint /bulk-fix). El prefijo
// [INVENTORY_DRIFT] permite alertar por logs. Deja rastro en auditoría si hay descuadres.
export function startReconciliationJob(payload: any): void {
  if (process.env.RECON_ENABLED !== 'true') {
    payload.logger?.info?.('[Reconciliación] Job nocturno deshabilitado (RECON_ENABLED != true).');
    return;
  }
  if (reconInterval) return;

  const intervalMs = parseInt(process.env.RECON_INTERVAL || `${24 * 60 * 60 * 1000}`); // 24h por defecto

  const run = async () => {
    try {
      const { count, scanned, inconsistencies } = await reconcileAll(payload);
      if (count > 0) {
        console.warn(`[INVENTORY_DRIFT] Reconciliación: ${count}/${scanned} productos con descuadre de inventario. Revise la pantalla de Reconciliación.`);
        for (const inc of inconsistencies.slice(0, 50)) {
          console.warn(`[INVENTORY_DRIFT]   ${inc.sku || inc.id} (${inc.type}): ${inc.details}`);
        }
        logAudit({
          collectionSlug: 'productos',
          operation: 'update',
          changes: { reconciliacion: { after: `${count} productos con descuadre (de ${scanned})` } },
          sourceOverride: 'recon_job',
        });
      } else {
        console.log(`[Reconciliación] OK: ${scanned} productos, sin descuadres.`);
      }
    } catch (err: any) {
      console.error('[Reconciliación] Error en el job:', err?.message || err);
    }
  };

  console.log(`[Reconciliación] Job nocturno activo cada ${Math.round(intervalMs / 3600000)}h.`);
  // run() captura sus propios errores (nunca rechaza), así que no necesita .catch.
  void run();
  reconInterval = setInterval(() => { void run(); }, intervalMs);
}

export function stopReconciliationJob(): void {
  if (reconInterval) { clearInterval(reconInterval); reconInterval = null; }
}
