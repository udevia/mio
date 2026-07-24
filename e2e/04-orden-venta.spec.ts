import { test, expect } from '@playwright/test';
import { adminToken, activeExchangeId, createDoc, updateDoc, deleteDoc } from './helpers/api';
import { productByCode, snapshotProduct, assertQuantityEqualsBuckets, diffSnapshots, closeDb, db } from './helpers/db';

const FACTURADO_ID = '6938caf5d53520e0e78eb852';
const ANULADO_ID = '6938cb05d53520e0e78eb86f';

/**
 * Ciclo de vida de una orden de venta contra la BD real. La creación por REST
 * (POST /api/ordenes) es EXACTAMENTE la misma ruta que usan el storefront y el
 * POS: dispara el mismo afterChange(create) que descarga inventario.
 * Bug histórico verificado: anular y luego eliminar reponía el stock DOS veces.
 */
test.describe('Orden de venta — descargo, anulación y eliminación', () => {
  let token: string;
  let productId: string;
  let exchangeId: string;

  test.beforeAll(async ({ request }) => {
    token = await adminToken(request);
    exchangeId = await activeExchangeId(request, token);
    productId = String((await productByCode('E2E-SIMPLE'))!._id);

    // Garantizar stock en MAIN para vender (ajuste real vía hooks)
    const snap = await snapshotProduct(productId);
    if (snap.stockMain < 10) {
      const adj = await createDoc(request, token, 'inventory-adjustments', {
        type: 'increase_adjustment',
        status: 'draft',
        warehouse: 'MAIN',
        date: new Date().toISOString(),
        notes: 'E2E: stock para venta',
        items: [{ product: productId, quantity: 50 }],
      });
      await updateDoc(request, token, 'inventory-adjustments', adj.id, { status: 'completed' });
    }
  });

  test.afterAll(async () => { await closeDb(); });

  test('crear orden descarga; anular repone; eliminar NO repone otra vez', async ({ request }) => {
    const before = await snapshotProduct(productId);

    // 1. Crear la orden (misma ruta que storefront/POS)
    const order = await createDoc(request, token, 'ordenes', {
      status: FACTURADO_ID,
      products: [{ product: [productId], quantity: '4', price: '10' }],
      total: '40',
      exchange: exchangeId,
      paymentCash: [{ amount: 40, currency: 'USD' }],
    });

    let snap = await snapshotProduct(productId);
    console.log('[venta]', diffSnapshots(before, snap));
    expect(snap.stockMain).toBe(before.stockMain - 4);
    expect(snap.movimientos).toBe(before.movimientos + 1);
    assertQuantityEqualsBuckets(snap, 'tras venta');

    // 2. Anular la orden → reposición (una vez)
    const cancel = await updateDoc(request, token, 'ordenes', order.id, { status: ANULADO_ID });
    expect(cancel.ok, JSON.stringify(cancel.body)).toBeTruthy();

    snap = await snapshotProduct(productId);
    console.log('[anulación]', diffSnapshots(before, snap));
    expect(snap.stockMain).toBe(before.stockMain); // repuesto exacto
    expect(snap.movimientos).toBe(before.movimientos + 2);

    // Verificar flag de reversión en la BD
    const d = await db();
    const orderDoc: any = await d.collection('ordenes').findOne({ number: order.number });
    expect(orderDoc.inventoryReverted).toBe(true);

    // 3. Eliminar la orden anulada → BUG original: reponía OTRA vez (stock inflado).
    const del = await deleteDoc(request, token, 'ordenes', order.id);
    expect(del.ok, JSON.stringify(del.body)).toBeTruthy();

    snap = await snapshotProduct(productId);
    console.log('[eliminación]', diffSnapshots(before, snap));
    expect(snap.stockMain).toBe(before.stockMain);            // SIN doble reposición
    expect(snap.movimientos).toBe(before.movimientos + 2);    // ningún movimiento extra
    assertQuantityEqualsBuckets(snap, 'tras eliminar orden anulada');
  });

  test('eliminar una orden NO anulada repone una sola vez', async ({ request }) => {
    const before = await snapshotProduct(productId);

    const order = await createDoc(request, token, 'ordenes', {
      status: FACTURADO_ID,
      products: [{ product: [productId], quantity: '3', price: '10' }],
      total: '30',
      exchange: exchangeId,
      paymentCash: [{ amount: 30, currency: 'USD' }],
    });

    let snap = await snapshotProduct(productId);
    expect(snap.stockMain).toBe(before.stockMain - 3);

    const del = await deleteDoc(request, token, 'ordenes', order.id);
    expect(del.ok, JSON.stringify(del.body)).toBeTruthy();

    snap = await snapshotProduct(productId);
    console.log('[delete directo]', diffSnapshots(before, snap));
    expect(snap.stockMain).toBe(before.stockMain);
    assertQuantityEqualsBuckets(snap, 'tras eliminar orden activa');
  });

  test('la venta sin stock suficiente se rechaza y no deja estado parcial', async ({ request }) => {
    const before = await snapshotProduct(productId);

    const res = await request.post('/api/ordenes', {
      headers: { Authorization: `JWT ${token}` },
      data: {
        status: FACTURADO_ID,
        products: [{ product: [productId], quantity: String(before.stockMain + 1000), price: '10' }],
        total: '99999',
        exchange: exchangeId,
      },
    });
    expect(res.ok()).toBeFalsy();

    const snap = await snapshotProduct(productId);
    expect(snap.stockMain).toBe(before.stockMain);
    expect(snap.movimientos).toBe(before.movimientos);
  });
});
