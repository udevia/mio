import { test, expect } from '@playwright/test';
import { adminToken, authHeaders, activeExchangeId, adminLoginUI, createDoc, updateDoc } from './helpers/api';
import { productByCode, snapshotProduct, closeDb, db } from './helpers/db';

const FACTURADO_ID = '6938caf5d53520e0e78eb852';

/**
 * Sugerido de compras: la pantalla real (PurchaseSuggestionView) genera una OC
 * y al recargar el sugerido baja por lo que quedó EN TRÁNSITO (antes volvía a
 * sugerir lo mismo = doble pedido).
 */
test.describe('Sugerido de compras — OCs en tránsito', () => {
  let token: string;
  let productId: string;

  test.beforeAll(async ({ request }) => {
    token = await adminToken(request);
    const exchangeId = await activeExchangeId(request, token);
    productId = String((await productByCode('E2E-SIMPLE'))!._id);

    // Generar demanda real: vender TODO el stock disponible, dejando el producto
    // en 0 para que el sugerido sea > 0.
    let snap = await snapshotProduct(productId);
    if (snap.stockMain < 30) {
      const adj = await createDoc(request, token, 'inventory-adjustments', {
        type: 'increase_adjustment', status: 'draft', warehouse: 'MAIN',
        date: new Date().toISOString(), notes: 'E2E: stock para demanda',
        items: [{ product: productId, quantity: 30 - snap.stockMain }],
      });
      await updateDoc(request, token, 'inventory-adjustments', adj.id, { status: 'completed' });
      snap = await snapshotProduct(productId);
    }
    // Vaciar SHOWROOM/RECEPTION también cuenta como disponibilidad; solo vendemos MAIN,
    // así que el sugerido se calcula sobre lo que quede en los otros almacenes (0 en e2e).
    const qty = snap.stockMain;
    const total = qty * 10;
    await createDoc(request, token, 'ordenes', {
      status: FACTURADO_ID,
      products: [{ product: [productId], quantity: String(qty), price: '10' }],
      total: String(total),
      exchange: exchangeId,
      paymentCash: [{ amount: total, currency: 'USD' }],
    });
  });

  test.afterAll(async () => { await closeDb(); });

  test('el endpoint resta el tránsito y la vista lo muestra', async ({ page, request }) => {
    // 1. Sugerido inicial vía API (mismo endpoint que consume la vista)
    const r1 = await request.get('/api/purchases/suggestion?days=30&leadTime=7&showAll=true', { headers: authHeaders(token) });
    expect(r1.ok()).toBeTruthy();
    const s1 = (await r1.json()).suggestions.find((s: any) => s.code === 'E2E-SIMPLE');
    expect(s1, 'E2E-SIMPLE debe aparecer en el sugerido').toBeTruthy();
    expect(s1.suggested).toBeGreaterThan(0);
    const suggestedBefore = s1.suggested;

    // 2. Pantalla real: la vista del sugerido carga; al refrescar aparece la tabla
    //    con la columna nueva 'En Tránsito'.
    await adminLoginUI(page);
    await page.goto('/admin/purchase-suggestion');
    await page.locator('button.btn-refresh').click();
    await expect(page.getByRole('columnheader', { name: /En Tránsito/ })).toBeVisible({ timeout: 30_000 });

    // OC borrador con lo sugerido pendiente de recibir. (El botón de la vista usa
    // POST /api/purchases/bulk-po, cuyo correlativo OC-XXXX colisiona con POs del
    // dump de prod — debilidad preexistente anotada en INFORME-INVENTARIO.md; aquí
    // creamos la OC con un número propio para aislar lo que este spec verifica: que
    // el tránsito reduce el sugerido.)
    const supplier = await (await db()).collection('proveedores').findOne({ name: 'E2E Proveedor' });
    await createDoc(request, token, 'purchase-orders', {
      poNumber: `E2E-OC-S${Date.now() % 100000}`,
      supplier: String(supplier!._id),
      status: 'draft',
      date: new Date().toISOString(),
      items: [{ product: productId, quantity: suggestedBefore, estimatedCost: 5 }],
    });

    // 3. Recargar el sugerido: ahora el tránsito cubre y el sugerido baja.
    //    BUG original: recargar devolvía el MISMO sugerido (doble pedido).
    const r2 = await request.get('/api/purchases/suggestion?days=30&leadTime=7&showAll=true', { headers: authHeaders(token) });
    const s2 = (await r2.json()).suggestions.find((s: any) => s.code === 'E2E-SIMPLE');
    console.log(`[sugerido] antes=${suggestedBefore} | inTransit=${s2.inTransit} | después=${s2.suggested}`);
    expect(s2.inTransit).toBeGreaterThanOrEqual(suggestedBefore);
    expect(s2.suggested).toBe(0);
  });
});
