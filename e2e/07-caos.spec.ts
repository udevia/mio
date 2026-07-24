import { test, expect } from '@playwright/test';
import { adminToken, authHeaders, activeExchangeId, createDoc, updateDoc, deleteDoc } from './helpers/api';
import { productByCode, snapshotProduct, assertQuantityEqualsBuckets, reconcileFromKardex, closeDb, db } from './helpers/db';

const FACTURADO_ID = '6938caf5d53520e0e78eb852';
const ANULADO_ID = '6938cb05d53520e0e78eb86f';

/**
 * CAOS — acciones desordenadas y adversariales que intentan romper las validaciones
 * y provocar diferencias de inventario. No sigue el "camino feliz": mezcla operaciones
 * fuera de orden, reintentos, dobles anulaciones, ediciones de docs aplicados,
 * concurrencia y cantidades imposibles. Al final NADA debe haber movido inventario
 * de forma inconsistente: se reconcilia cada producto contra el Kardex y bucket↔lotes.
 *
 * La regla del test: cada intento "malicioso" DEBE ser rechazado (ok=false) o ser
 * un no-op idempotente; el inventario solo cambia por las operaciones legítimas, y
 * al cierre el ledger cuadra.
 */
test.describe('Caos — bordes de validación y consistencia', () => {
  let token: string;
  let exchangeId: string;
  let supplierId: string;
  let pid: string;

  test.beforeAll(async ({ request }) => {
    token = await adminToken(request);
    exchangeId = await activeExchangeId(request, token);
    pid = String((await productByCode('E2E-SIMPLE'))!._id);
    supplierId = String((await (await db()).collection('proveedores').findOne({ name: 'E2E Proveedor' }))!._id);
  });

  test.afterAll(async () => { await closeDb(); });

  test('un cargo válido, luego una tormenta de intentos inválidos; el ledger no se mueve de más', async ({ request }) => {
    const tag = `CAOS-${Date.now() % 1000000}`;
    const before = await snapshotProduct(pid);

    // ── Base legítima: cargar 100 unidades ────────────────────────────────────
    const adj = await createDoc(request, token, 'inventory-adjustments', {
      type: 'increase_adjustment', status: 'draft', warehouse: 'MAIN',
      date: new Date().toISOString(), notes: `${tag} base`, items: [{ product: pid, quantity: 100 }],
    });
    expect((await updateDoc(request, token, 'inventory-adjustments', adj.id, { status: 'completed' })).ok).toBeTruthy();
    const afterBase = await snapshotProduct(pid);
    expect(afterBase.stockMain).toBe(before.stockMain + 100);

    // Contador de estado para verificar que los ataques no muevan nada.
    const stockNow = async () => (await snapshotProduct(pid)).stockMain;
    const movsNow = async () => (await snapshotProduct(pid)).movimientos;
    let expectedStock = afterBase.stockMain;
    let expectedMovs = afterBase.movimientos;

    // ── Ataque 1: re-completar un ajuste ya aplicado (toggle) ─────────────────
    expect((await updateDoc(request, token, 'inventory-adjustments', adj.id, { status: 'draft' })).ok).toBeFalsy();
    expect((await updateDoc(request, token, 'inventory-adjustments', adj.id, { status: 'completed', items: [{ product: pid, quantity: 999 }] })).ok).toBeFalsy();
    expect(await stockNow()).toBe(expectedStock);

    // ── Ataque 2: eliminar el ajuste aplicado (stock fantasma) ────────────────
    expect((await deleteDoc(request, token, 'inventory-adjustments', adj.id)).ok).toBeFalsy();
    expect(await stockNow()).toBe(expectedStock);

    // ── Ataque 3: vender más de lo que hay ────────────────────────────────────
    const oversell = await request.post('/api/ordenes', {
      headers: authHeaders(token),
      data: { status: FACTURADO_ID, exchange: exchangeId, total: '999999',
        products: [{ product: [pid], quantity: String(expectedStock + 5000), price: '10' }],
        paymentCash: [{ amount: 999999, currency: 'USD' }] },
    });
    expect(oversell.ok()).toBeFalsy();
    expect(await stockNow()).toBe(expectedStock); // barrera atómica: nada salió

    // ── Ataque 4: vender cantidad negativa / cero ─────────────────────────────
    for (const q of ['-10', '0']) {
      const r = await request.post('/api/ordenes', {
        headers: authHeaders(token),
        data: { status: FACTURADO_ID, exchange: exchangeId, total: '0',
          products: [{ product: [pid], quantity: q, price: '10' }], paymentCash: [{ amount: 0, currency: 'USD' }] },
      });
      // debe rechazarse (cantidad inválida o pago insuficiente); si acaso pasa, no debe descargar
      if (r.ok()) expect(await stockNow()).toBe(expectedStock);
    }
    expect(await stockNow()).toBe(expectedStock);

    // ── Ataque 5: traspaso de más de lo disponible entre almacenes ────────────
    const badTransfer = await createDoc(request, token, 'internal-transfers', {
      fromWarehouse: 'MAIN', toWarehouse: 'SHOWROOM', status: 'draft', date: new Date().toISOString(),
      items: [{ product: pid, quantity: expectedStock + 1000 }],
    });
    const badTransferDone = await updateDoc(request, token, 'internal-transfers', badTransfer.id, { status: 'completed' });
    expect(badTransferDone.ok).toBeFalsy(); // el guard $gte del origen lo frena
    const afterBadTransfer = await snapshotProduct(pid);
    expect(afterBadTransfer.stockMain).toBe(expectedStock);
    // no quedó showroom inflado ni bucket roto
    assertQuantityEqualsBuckets(afterBadTransfer, 'tras traspaso inválido');

    // ── Ataque 6: una venta legítima, anularla DOS veces + eliminar ───────────
    const prodDoc: any = await (await db()).collection('productos').findOne({ _id: new (require('mongoose').Types.ObjectId)(pid) });
    const unitPrice = Number(prodDoc.price); // precio fresco (la barrera exige coincidencia)
    const venta = await createDoc(request, token, 'ordenes', {
      status: FACTURADO_ID, exchange: exchangeId, total: String(20 * unitPrice),
      products: [{ product: [pid], quantity: '20', price: String(unitPrice) }], paymentCash: [{ amount: 20 * unitPrice, currency: 'USD' }],
    });
    expectedStock -= 20; expectedMovs += 1;
    expect(await stockNow()).toBe(expectedStock);

    // anular (repone) — una vez
    expect((await updateDoc(request, token, 'ordenes', venta.id, { status: ANULADO_ID })).ok).toBeTruthy();
    expectedStock += 20; expectedMovs += 1;
    expect(await stockNow()).toBe(expectedStock);
    // re-anular (mismo estado) y eliminar: NO deben reponer de nuevo
    await updateDoc(request, token, 'ordenes', venta.id, { status: ANULADO_ID });
    await deleteDoc(request, token, 'ordenes', venta.id);
    expect(await stockNow()).toBe(expectedStock); // sin doble reposición

    // ── Ataque 7: transformación con retry agresivo (mismo orderId) ───────────
    const draft = await request.post('/api/inventory-transformation/save-draft', {
      headers: authHeaders(token),
      data: { items: [{ unitId: pid, bulkId: pid, qtyToTransform: 1, unitsPerBulto: 1 }], notes: `${tag}` },
    });
    // pid no es bulto real; si el motor lo permite igual, disparamos 3 veces el MISMO orderId
    if (draft.ok()) {
      const { orderId } = await draft.json();
      const body = { orderId, transformations: [{ unitId: pid, bulkId: pid, qtyToTransform: 1, unitsPerBulto: 1 }] };
      const results = await Promise.all([
        request.post('/api/inventory-transformation/execute', { headers: authHeaders(token), data: body }),
        request.post('/api/inventory-transformation/execute', { headers: authHeaders(token), data: body }),
        request.post('/api/inventory-transformation/execute', { headers: authHeaders(token), data: body }),
      ]);
      const oks = results.filter(r => r.ok()).length;
      // Como mucho UNA ejecución puede prosperar (lock pending→processing); las otras 409.
      expect(oks).toBeLessThanOrEqual(1);
    }

    // ── Ataque 8: escribir el Kardex a mano (ledger inmutable) ────────────────
    const rawMov = await request.post('/api/inventory-movements', {
      headers: authHeaders(token),
      data: { product: pid, type: 'in', concept: 'purchase', warehouse: 'MAIN', quantity: 500 },
    });
    expect(rawMov.ok()).toBeFalsy(); // create bloqueado por access

    // ── CIERRE: el inventario solo refleja lo legítimo, y el ledger cuadra ─────
    const finalSnap = await snapshotProduct(pid);
    console.log(`[caos cierre] stockMain=${finalSnap.stockMain} esperado=${expectedStock} movs=${finalSnap.movimientos}`);
    assertQuantityEqualsBuckets(finalSnap, 'caos cierre');
    await reconcileFromKardex(pid, 'caos cierre');
    // bucket MAIN respaldado por lotes (el fix A.1: entrada sin lote → INICIAL)
    expect(finalSnap.sumLotsPorAlmacen['MAIN'] || 0).toBe(finalSnap.stockMain);
    // el stock del producto debe ser exactamente el esperado por las ops legítimas
    expect(finalSnap.stockMain).toBe(expectedStock);
  });
});
