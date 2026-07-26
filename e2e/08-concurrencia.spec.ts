import { test, expect } from '@playwright/test';
import { adminToken, authHeaders, activeExchangeId, createDoc, updateDoc } from './helpers/api';
import { productByCode, snapshotProduct, assertQuantityEqualsBuckets, reconcileFromKardex, closeDb, db } from './helpers/db';

const FACTURADO_ID = '6938caf5d53520e0e78eb852';

/**
 * CONCURRENCIA — dispara ventas simultáneas del mismo producto cuya demanda total
 * supera el stock. Prueba que el guard atómico $gte del motor aguanta bajo
 * paralelismo real: NUNCA se sobrevende (bucket ≥ 0), el stock final == lo que
 * realmente cabía, y el ledger reconcilia.
 *
 * Nota: cada orden lleva una cantidad distinta (→ total distinto) a propósito, para
 * no chocar con el guard anti-duplicados por ráfaga (que bloquea mismo total+usuario
 * en 60s) y aislar así la barrera de STOCK.
 */
test.describe('Concurrencia — no sobreventa bajo paralelismo', () => {
  let token: string;
  let exchangeId: string;
  let pid: string;

  const reset = async (to: number, request: any) => {
    const d = await db();
    const idObj = new (require('mongoose').Types.ObjectId)(pid);
    await d.collection('inventory-movements').deleteMany({ product: { $in: [pid, idObj] } });
    await d.collection('inventory-lots').deleteMany({ product: { $in: [pid, idObj] } });
    await d.collection('productos').updateOne({ _id: idObj }, { $set: { stockMain: 0, stockReception: 0, stockShowroom: 0, stockDamaged: 0, quantity: 0, kardexSequence: 0, price: 10, lastPurchaseCost: 5 } });
    const adj = await createDoc(request, token, 'inventory-adjustments', {
      type: 'increase_adjustment', status: 'draft', warehouse: 'MAIN', date: new Date().toISOString(),
      notes: 'stock concurrencia', items: [{ product: pid, quantity: to }],
    });
    await updateDoc(request, token, 'inventory-adjustments', adj.id, { status: 'completed' });
  };

  test.beforeAll(async ({ request }) => {
    token = await adminToken(request);
    exchangeId = await activeExchangeId(request, token);
    pid = String((await productByCode('E2E-SIMPLE'))!._id);
  });

  test.afterAll(async () => { await closeDb(); });

  // Descargos concurrentes vía ajustes (decrease_adjustment): cada uno es su propio
  // documento, sin número único que colisione, así que la contención real es el guard
  // $gte del motor sobre el bucket. Aísla la barrera anti-sobreventa del inventario.
  const fireConcurrentDescargos = async (request: any, qtys: number[]) => {
    // Crear todos los ajustes en borrador (secuencial, no toca stock aún)...
    const ids: string[] = [];
    for (const q of qtys) {
      const adj = await createDoc(request, token, 'inventory-adjustments', {
        type: 'decrease_adjustment', status: 'draft', warehouse: 'MAIN', date: new Date().toISOString(),
        notes: `descargo concurrente ${q}`, items: [{ product: pid, quantity: q }],
      });
      ids.push(adj.id);
    }
    // ...y completarlos TODOS a la vez: aquí compiten por el stock (afterChange → $gte).
    const results = await Promise.all(ids.map((id, i) =>
      updateDoc(request, token, 'inventory-adjustments', id, { status: 'completed' }).then((r) => ({ r, q: qtys[i] }))
    ));
    return results;
  };

  test('descargos simultáneos con demanda > stock: nunca sobrevende y el ledger cuadra', async ({ request }) => {
    await reset(100, request);
    expect((await snapshotProduct(pid)).stockMain).toBe(100);

    // 20 descargos de 5..24 uds = demanda ~290 vs 100 de stock.
    const qtys = Array.from({ length: 20 }, (_, i) => 5 + i);
    const results = await fireConcurrentDescargos(request, qtys);

    const applied = results.filter(({ r }) => r.ok).map(({ q }) => q);
    const sold = applied.reduce((a, b) => a + b, 0);
    const rejected = results.length - applied.length;
    console.log(`[concurrencia] aplicados ${applied.length} descargos (${sold} uds), ${rejected} rechazados; stock inicial 100`);

    const after = await snapshotProduct(pid);
    expect(after.stockMain).toBeGreaterThanOrEqual(0);   // nunca negativo (invariante duro)
    expect(sold).toBeLessThanOrEqual(100);               // no salió más de lo que había
    expect(after.stockMain).toBe(100 - sold);            // sin fugas
    expect(rejected).toBeGreaterThan(0);                 // la barrera $gte actuó
    assertQuantityEqualsBuckets(after, 'concurrencia cierre');
    await reconcileFromKardex(pid, 'concurrencia cierre');
    expect(after.sumLotsPorAlmacen['MAIN'] || 0).toBe(after.stockMain);
  });

  test('límite exacto: descargos que suman más que el stock, solo caben los que alcanzan', async ({ request }) => {
    await reset(30, request);
    // 30 + 29 = 59 contra 30: no pueden caber ambos.
    const results = await fireConcurrentDescargos(request, [30, 29]);
    const applied = results.filter(({ r }) => r.ok).map(({ q }) => q);
    const sold = applied.reduce((a, b) => a + b, 0);
    console.log(`[concurrencia límite] ${applied.length}/2 aplicados (${sold} uds) contra stock 30`);

    const after = await snapshotProduct(pid);
    expect(after.stockMain).toBeGreaterThanOrEqual(0);
    expect(sold).toBeLessThanOrEqual(30);
    expect(after.stockMain).toBe(30 - sold);
    await reconcileFromKardex(pid, 'concurrencia límite');
  });

  test('contador atómico: ventas simultáneas obtienen números de orden únicos (no colisión)', async ({ request }) => {
    await reset(500, request); // stock de sobra: aquí probamos la NUMERACIÓN, no el stock
    // 12 ventas simultáneas con cantidades distintas (→ totales distintos, para no chocar
    // con el guard anti-duplicados por ráfaga). Antes del contador atómico, casi todas
    // fallaban con 500 por número ORD-XXXXX duplicado (índice único).
    const qtys = Array.from({ length: 12 }, (_, i) => 1 + i);
    const results = await Promise.all(qtys.map((q) =>
      request.post('/api/ordenes', {
        headers: authHeaders(token),
        data: {
          status: FACTURADO_ID, exchange: exchangeId, total: String(q * 10),
          products: [{ product: [pid], quantity: String(q), price: '10' }],
          paymentCash: [{ amount: q * 10, currency: 'USD' }],
        },
      })
    ));
    const ok = results.filter((r) => r.ok());
    const bodies = await Promise.all(ok.map((r) => r.json()));
    const numbers = bodies.map((b) => b?.doc?.number).filter(Boolean);
    console.log(`[numeración] ${ok.length}/12 creadas, números únicos: ${new Set(numbers).size}`);

    // Todas deben crearse (hay stock) y con número único — cero colisiones.
    expect(ok.length).toBe(12);
    expect(new Set(numbers).size).toBe(12);
  });
});
