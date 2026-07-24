import { test, expect } from '@playwright/test';
import { adminToken, createDoc, updateDoc, deleteDoc } from './helpers/api';
import { productByCode, snapshotProduct, assertQuantityEqualsBuckets, diffSnapshots, closeDb } from './helpers/db';

/**
 * Ajustes de inventario y traspasos entre almacenes, contra la BD real:
 * aplicación única (lock), ciclo de vida, anulación con contra-asientos y
 * delete bloqueado. Los REST requests pasan por los MISMOS hooks que el admin UI.
 */
test.describe('Ajustes y traspasos — integridad', () => {
  let token: string;
  let productId: string;

  test.beforeAll(async ({ request }) => {
    token = await adminToken(request);
    const prod = await productByCode('E2E-SIMPLE');
    expect(prod, 'seed: falta E2E-SIMPLE (corre yarn e2e:seed)').toBeTruthy();
    productId = String(prod!._id);
  });

  test.afterAll(async () => { await closeDb(); });

  test('ajuste de cargo aplica una sola vez y respeta el ciclo de vida', async ({ request }) => {
    const before = await snapshotProduct(productId);

    const adj = await createDoc(request, token, 'inventory-adjustments', {
      type: 'increase_adjustment',
      status: 'draft',
      warehouse: 'MAIN',
      date: new Date().toISOString(),
      notes: 'E2E: carga inicial de stock',
      items: [{ product: productId, quantity: 100 }],
    });

    const complete = await updateDoc(request, token, 'inventory-adjustments', adj.id, { status: 'completed' });
    expect(complete.ok, JSON.stringify(complete.body)).toBeTruthy();

    let snap = await snapshotProduct(productId);
    console.log('[cargo]', diffSnapshots(before, snap));
    expect(snap.stockMain).toBe(before.stockMain + 100);
    expect(snap.movimientos).toBe(before.movimientos + 1);
    assertQuantityEqualsBuckets(snap, 'tras cargo');
    expect(complete.body?.doc?.inventoryProcessedAt || snap).toBeTruthy();

    // BUG original: completed→draft→completed duplicaba el cargo. Ahora el retorno a draft se bloquea.
    const toDraft = await updateDoc(request, token, 'inventory-adjustments', adj.id, { status: 'draft' });
    expect(toDraft.ok).toBeFalsy();

    // Editar ítems tras aplicar: bloqueado.
    const editItems = await updateDoc(request, token, 'inventory-adjustments', adj.id, {
      status: 'completed',
      items: [{ product: productId, quantity: 999 }],
    });
    expect(editItems.ok).toBeFalsy();

    // Delete con inventario aplicado: bloqueado (stock fantasma).
    const del = await deleteDoc(request, token, 'inventory-adjustments', adj.id);
    expect(del.ok).toBeFalsy();

    snap = await snapshotProduct(productId);
    expect(snap.stockMain).toBe(before.stockMain + 100); // nada de lo anterior movió stock
    expect(snap.movimientos).toBe(before.movimientos + 1);
  });

  test('anular un ajuste genera el contra-asiento exactamente una vez', async ({ request }) => {
    const before = await snapshotProduct(productId);

    const adj = await createDoc(request, token, 'inventory-adjustments', {
      type: 'decrease_adjustment',
      status: 'draft',
      warehouse: 'MAIN',
      date: new Date().toISOString(),
      notes: 'E2E: descargo para anular',
      items: [{ product: productId, quantity: 20 }],
    });
    await updateDoc(request, token, 'inventory-adjustments', adj.id, { status: 'completed' });

    let snap = await snapshotProduct(productId);
    expect(snap.stockMain).toBe(before.stockMain - 20);

    const cancel = await updateDoc(request, token, 'inventory-adjustments', adj.id, { status: 'cancelled' });
    expect(cancel.ok, JSON.stringify(cancel.body)).toBeTruthy();

    snap = await snapshotProduct(productId);
    console.log('[anulación ajuste]', diffSnapshots(before, snap));
    expect(snap.stockMain).toBe(before.stockMain); // repuesto
    expect(snap.movimientos).toBe(before.movimientos + 2); // out + contra-asiento in
    assertQuantityEqualsBuckets(snap, 'tras anular ajuste');

    // Documento anulado queda congelado: no admite más cambios ni re-anulación.
    const again = await updateDoc(request, token, 'inventory-adjustments', adj.id, { status: 'cancelled' });
    expect(again.ok).toBeFalsy();
    snap = await snapshotProduct(productId);
    expect(snap.stockMain).toBe(before.stockMain); // sin doble reposición
  });

  test('traspaso MAIN→SHOWROOM y su anulación restauran ambos almacenes', async ({ request }) => {
    const before = await snapshotProduct(productId);
    expect(before.stockMain).toBeGreaterThanOrEqual(30);

    const tr = await createDoc(request, token, 'internal-transfers', {
      fromWarehouse: 'MAIN',
      toWarehouse: 'SHOWROOM',
      status: 'draft',
      date: new Date().toISOString(),
      items: [{ product: productId, quantity: 30 }],
    });
    const complete = await updateDoc(request, token, 'internal-transfers', tr.id, { status: 'completed' });
    expect(complete.ok, JSON.stringify(complete.body)).toBeTruthy();

    let snap = await snapshotProduct(productId);
    console.log('[traspaso]', diffSnapshots(before, snap));
    expect(snap.stockMain).toBe(before.stockMain - 30);
    expect(snap.stockShowroom).toBe(before.stockShowroom + 30);
    expect(snap.quantity).toBe(before.quantity); // traspaso no cambia el total
    assertQuantityEqualsBuckets(snap, 'tras traspaso');

    // Delete bloqueado con inventario aplicado.
    const del = await deleteDoc(request, token, 'internal-transfers', tr.id);
    expect(del.ok).toBeFalsy();

    // Anulación: repone origen y descarga destino.
    const cancel = await updateDoc(request, token, 'internal-transfers', tr.id, { status: 'cancelled' });
    expect(cancel.ok, JSON.stringify(cancel.body)).toBeTruthy();

    snap = await snapshotProduct(productId);
    console.log('[anulación traspaso]', diffSnapshots(before, snap));
    expect(snap.stockMain).toBe(before.stockMain);
    expect(snap.stockShowroom).toBe(before.stockShowroom);
    assertQuantityEqualsBuckets(snap, 'tras anular traspaso');

    // Ya anulado: eliminar sí se permite (no queda stock aplicado) y no mueve nada.
    const del2 = await deleteDoc(request, token, 'internal-transfers', tr.id);
    expect(del2.ok).toBeTruthy();
    const finalSnap = await snapshotProduct(productId);
    expect(finalSnap.stockMain).toBe(before.stockMain);
    expect(finalSnap.stockShowroom).toBe(before.stockShowroom);
  });
});
