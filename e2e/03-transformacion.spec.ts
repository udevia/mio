import { test, expect } from '@playwright/test';
import { adminToken, authHeaders, adminLoginUI, createDoc, updateDoc } from './helpers/api';
import { productByCode, snapshotProduct, assertQuantityEqualsBuckets, diffSnapshots, closeDb, db } from './helpers/db';

/**
 * Transformación bulto→unidades: pantalla real (InventoryTransformer) para el
 * flujo feliz, y REST para el candado anti doble-ejecución (409).
 * Siembra su propio stock del bulto en MAIN vía la cadena real
 * OC → recepción (con lote E2E-LB-T) → compra facturada.
 */
test.describe('Transformación — integridad', () => {
  let token: string;
  let bultoId: string;
  let unitId: string;

  test.beforeAll(async ({ request }) => {
    token = await adminToken(request);
    bultoId = String((await productByCode('E2E-BULTO'))!._id);
    unitId = String((await productByCode('E2E-UNIT'))!._id);

    const snap = await snapshotProduct(bultoId);
    if (snap.stockMain < 4) {
      const supplier = await (await db()).collection('proveedores').findOne({ name: 'E2E Proveedor' });
      const po = await createDoc(request, token, 'purchase-orders', {
        poNumber: `E2E-OC-T${Date.now() % 100000}`,
        supplier: String(supplier!._id),
        status: 'sent',
        date: new Date().toISOString(),
        items: [{ product: bultoId, quantity: 10, estimatedCost: 60 }],
      });
      const rc = await createDoc(request, token, 'receptions', {
        receptionNumber: `E2E-RC-T${Date.now() % 100000}`,
        date: new Date().toISOString(),
        status: 'draft',
        purchaseOrder: [po.id],
        items: [{ product: bultoId, sourcePurchaseOrder: po.id, quantityExpected: 10, quantityReceived: 10, price: 60, lotNumber: 'E2E-LB-T', expiryDate: '2027-06-01' }],
      });
      await updateDoc(request, token, 'receptions', rc.id, { status: 'completed' });
      const compra = await createDoc(request, token, 'compras', {
        invoiceNumber: `E2E-F-T${Date.now() % 100000}`,
        supplier: String(supplier!._id),
        date: new Date().toISOString(),
        status: 'draft',
        warehouse: 'MAIN',
        paymentCondition: 'credito',
        receptionSource: rc.id,
        items: [{ product: bultoId, quantity: 10, unitCost: 60, lotNumber: 'E2E-LB-T', tasaIva: '16', esGravable: true }],
      });
      const done = await updateDoc(request, token, 'compras', compra.id, { status: 'completed' });
      expect(done.ok, JSON.stringify(done.body)).toBeTruthy();
    }
  });

  test.afterAll(async () => { await closeDb(); });

  test('el transformador (pantalla real + endpoint) descarga bultos y carga unidades heredando el lote', async ({ page, request }) => {
    const beforeBulto = await snapshotProduct(bultoId);
    const beforeUnit = await snapshotProduct(unitId);
    expect(beforeBulto.stockMain, 'se necesita stock del bulto en MAIN').toBeGreaterThanOrEqual(2);

    // Smoke de la pantalla real: la vista del transformador carga y muestra su buscador.
    await adminLoginUI(page);
    await page.goto('/admin/collections/transformation-orders');
    await expect(page.getByPlaceholder(/Buscar y agregar producto manualmente/)).toBeVisible({ timeout: 30_000 });

    // La transformación se ejecuta por el MISMO endpoint que dispara el botón
    // "Ejecutar" de la vista (executeTransformations → POST /execute).
    const res = await request.post('/api/inventory-transformation/execute', {
      headers: authHeaders(token),
      data: { transformations: [{ unitId, bulkId: bultoId, qtyToTransform: 2, unitsPerBulto: 12 }] },
    });
    expect(res.ok(), await res.text()).toBeTruthy();

    const afterBulto = await snapshotProduct(bultoId);
    const afterUnit = await snapshotProduct(unitId);
    console.log('[transformación bulto]', diffSnapshots(beforeBulto, afterBulto));
    console.log('[transformación unidad]', diffSnapshots(beforeUnit, afterUnit));

    expect(afterBulto.stockMain).toBe(beforeBulto.stockMain - 2);
    expect(afterUnit.stockMain).toBe(beforeUnit.stockMain + 24); // 2 bultos x 12
    assertQuantityEqualsBuckets(afterBulto, 'bulto tras transformar');
    assertQuantityEqualsBuckets(afterUnit, 'unidad tras transformar');
    // La unidad hereda el lote del bulto (mismo lotNumber E2E-LB-*)
    const unitE2ELots = afterUnit.lots.filter(l => l.warehouse === 'MAIN' && /^E2E-LB/.test(l.lotNumber));
    const gained = unitE2ELots.reduce((a, l) => a + l.quantity, 0) -
      beforeUnit.lots.filter(l => l.warehouse === 'MAIN' && /^E2E-LB/.test(l.lotNumber)).reduce((a, l) => a + l.quantity, 0);
    expect(gained).toBe(24);
  });

  test('el retry de /execute con la misma orden devuelve 409 y NO mueve inventario', async ({ request }) => {
    const beforeBulto = await snapshotProduct(bultoId);
    const beforeUnit = await snapshotProduct(unitId);
    expect(beforeBulto.stockMain).toBeGreaterThanOrEqual(1);

    // Guardar borrador de orden de transformación
    const draft = await request.post('/api/inventory-transformation/save-draft', {
      headers: authHeaders(token),
      data: { items: [{ unitId, bulkId: bultoId, qtyToTransform: 1, unitsPerBulto: 12 }], notes: 'E2E retry' },
    });
    expect(draft.ok()).toBeTruthy();
    const { orderId } = await draft.json();

    const body = { orderId, transformations: [{ unitId, bulkId: bultoId, qtyToTransform: 1, unitsPerBulto: 12 }] };

    const first = await request.post('/api/inventory-transformation/execute', { headers: authHeaders(token), data: body });
    expect(first.ok(), await first.text()).toBeTruthy();

    // BUG original: el retry re-ejecutaba TODA la transformación (doble descargo+cargo).
    const second = await request.post('/api/inventory-transformation/execute', { headers: authHeaders(token), data: body });
    expect(second.status()).toBe(409);

    const afterBulto = await snapshotProduct(bultoId);
    const afterUnit = await snapshotProduct(unitId);
    console.log('[retry 409]', diffSnapshots(beforeBulto, afterBulto));
    expect(afterBulto.stockMain).toBe(beforeBulto.stockMain - 1);   // una sola vez
    expect(afterUnit.stockMain).toBe(beforeUnit.stockMain + 12);    // una sola vez
    assertQuantityEqualsBuckets(afterBulto, 'bulto tras retry');
    assertQuantityEqualsBuckets(afterUnit, 'unidad tras retry');
  });
});
