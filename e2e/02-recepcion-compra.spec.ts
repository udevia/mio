import { test, expect } from '@playwright/test';
import { adminToken, createDoc, updateDoc, deleteDoc } from './helpers/api';
import { productByCode, snapshotProduct, assertQuantityEqualsBuckets, assertBucketEqualsLots, diffSnapshots, closeDb, db } from './helpers/db';

/**
 * Cadena completa de compras: OC → recepción (con lote) → compra facturada
 * (RECEPTION → MAIN), verificando lotes reales en Mongo, idempotencia del cargo
 * y anulación que restaura stock + pendientes de la OC.
 */
test.describe('Recepción y compra — integridad', () => {
  let token: string;
  let productId: string;
  let supplierId: string;

  test.beforeAll(async ({ request }) => {
    token = await adminToken(request);
    const prod = await productByCode('E2E-BULTO');
    expect(prod, 'seed: falta E2E-BULTO').toBeTruthy();
    productId = String(prod!._id);
    const supplier = await (await db()).collection('proveedores').findOne({ name: 'E2E Proveedor' });
    supplierId = String(supplier!._id);
  });

  test.afterAll(async () => { await closeDb(); });

  test('recepción carga RECEPTION con lote, descuenta la OC, y su anulación lo revierte todo', async ({ request }) => {
    const before = await snapshotProduct(productId);

    const po = await createDoc(request, token, 'purchase-orders', {
      poNumber: 'E2E-OC-1',
      supplier: supplierId,
      status: 'sent',
      date: new Date().toISOString(),
      items: [{ product: productId, quantity: 50, estimatedCost: 60 }],
    });

    const rc = await createDoc(request, token, 'receptions', {
      receptionNumber: 'E2E-RC-1',
      date: new Date().toISOString(),
      status: 'draft',
      purchaseOrder: [po.id],
      items: [{
        product: productId,
        productName: 'E2E Bulto x12',
        sourcePurchaseOrder: po.id,
        quantityExpected: 50,
        quantityReceived: 20,
        price: 60,
        lotNumber: 'E2E-LB-1',
        expiryDate: '2027-01-01',
      }],
    });

    const complete = await updateDoc(request, token, 'receptions', rc.id, { status: 'completed' });
    expect(complete.ok, JSON.stringify(complete.body)).toBeTruthy();

    let snap = await snapshotProduct(productId);
    console.log('[recepción]', diffSnapshots(before, snap));
    expect(snap.stockReception).toBe(before.stockReception + 20);
    expect(snap.lots.find(l => l.lotNumber === 'E2E-LB-1' && l.warehouse === 'RECEPTION')?.quantity).toBe(20);
    assertQuantityEqualsBuckets(snap, 'tras recepción');
    assertBucketEqualsLots(snap, 'RECEPTION', 'tras recepción');

    // OC descontada
    const d = await db();
    let poDoc: any = await d.collection('purchase-orders').findOne({ poNumber: 'E2E-OC-1' });
    expect(Number(poDoc.items[0].receivedQuantity)).toBe(20);
    expect(Number(poDoc.items[0].pendingQuantity)).toBe(30);
    expect(poDoc.status).toBe('partial');

    // BUG original: completed→draft→completed duplicaba el cargo. Bloqueado.
    const toDraft = await updateDoc(request, token, 'receptions', rc.id, { status: 'draft' });
    expect(toDraft.ok).toBeFalsy();

    // Delete con inventario aplicado: bloqueado.
    const del = await deleteDoc(request, token, 'receptions', rc.id);
    expect(del.ok).toBeFalsy();

    // Anulación: descarga RECEPTION del lote exacto y restaura la OC.
    const cancel = await updateDoc(request, token, 'receptions', rc.id, { status: 'cancelled' });
    expect(cancel.ok, JSON.stringify(cancel.body)).toBeTruthy();

    snap = await snapshotProduct(productId);
    console.log('[anulación recepción]', diffSnapshots(before, snap));
    expect(snap.stockReception).toBe(before.stockReception);
    expect(snap.lots.find(l => l.lotNumber === 'E2E-LB-1')?.quantity || 0).toBe(0);
    assertQuantityEqualsBuckets(snap, 'tras anular recepción');

    poDoc = await d.collection('purchase-orders').findOne({ poNumber: 'E2E-OC-1' });
    expect(Number(poDoc.items[0].receivedQuantity)).toBe(0);
    expect(Number(poDoc.items[0].pendingQuantity)).toBe(50);
    expect(poDoc.status).toBe('sent');
  });

  test('compra facturada mueve RECEPTION→MAIN con lote y no puede duplicarse ni borrarse', async ({ request }) => {
    const before = await snapshotProduct(productId);

    // Nueva recepción de 10 bultos con lote
    const po = await createDoc(request, token, 'purchase-orders', {
      poNumber: 'E2E-OC-2',
      supplier: supplierId,
      status: 'sent',
      date: new Date().toISOString(),
      items: [{ product: productId, quantity: 10, estimatedCost: 60 }],
    });
    const rc = await createDoc(request, token, 'receptions', {
      receptionNumber: 'E2E-RC-2',
      date: new Date().toISOString(),
      status: 'draft',
      purchaseOrder: [po.id],
      items: [{ product: productId, sourcePurchaseOrder: po.id, quantityExpected: 10, quantityReceived: 10, price: 60, lotNumber: 'E2E-LB-2', expiryDate: '2027-06-01' }],
    });
    await updateDoc(request, token, 'receptions', rc.id, { status: 'completed' });

    // Compra vinculada a la recepción → al completar mueve RECEPTION→MAIN
    const compra = await createDoc(request, token, 'compras', {
      invoiceNumber: 'E2E-F-1',
      supplier: supplierId,
      date: new Date().toISOString(),
      status: 'draft',
      warehouse: 'MAIN',
      paymentCondition: 'credito',
      receptionSource: rc.id,
      items: [{ product: productId, quantity: 10, unitCost: 60, lotNumber: 'E2E-LB-2', tasaIva: '16', esGravable: true }],
    });
    const complete = await updateDoc(request, token, 'compras', compra.id, { status: 'completed' });
    expect(complete.ok, JSON.stringify(complete.body)).toBeTruthy();

    const snap = await snapshotProduct(productId);
    console.log('[compra completada]', diffSnapshots(before, snap));
    expect(snap.stockMain).toBe(before.stockMain + 10);
    expect(snap.stockReception).toBe(before.stockReception);
    expect(snap.lots.find(l => l.lotNumber === 'E2E-LB-2' && l.warehouse === 'MAIN')?.quantity).toBe(10);
    assertQuantityEqualsBuckets(snap, 'tras compra');
    assertBucketEqualsLots(snap, 'MAIN', 'tras compra');

    // completed→draft bloqueado; delete bloqueado.
    expect((await updateDoc(request, token, 'compras', compra.id, { status: 'draft' })).ok).toBeFalsy();
    expect((await deleteDoc(request, token, 'compras', compra.id)).ok).toBeFalsy();

    const snap2 = await snapshotProduct(productId);
    expect(snap2.stockMain).toBe(before.stockMain + 10); // nada se duplicó

    // Guard de anulación de recepción: la mercancía de RC-2 ya pasó a MAIN vía la
    // compra facturada, así que anular la recepción debe RECHAZARSE limpio (antes
    // dejaba el doc atascado en 'cancelled' con reverso a medias).
    const cancelRc = await updateDoc(request, token, 'receptions', rc.id, { status: 'cancelled' });
    expect(cancelRc.ok, 'anular recepción ya facturada debe rechazarse').toBeFalsy();
    // La recepción sigue 'completed', no quedó atascada en 'cancelled'
    const rcDoc: any = await (await db()).collection('receptions').findOne({ receptionNumber: 'E2E-RC-2' });
    expect(rcDoc.status).toBe('completed');

    // Anular la COMPRA sí funciona: repone RECEPTION y descarga MAIN, y su CxP
    // (a crédito, sin pagos) queda cancelada.
    const cancelCompra = await updateDoc(request, token, 'compras', compra.id, { status: 'cancelled' });
    expect(cancelCompra.ok, JSON.stringify(cancelCompra.body)).toBeTruthy();
    const snap3 = await snapshotProduct(productId);
    console.log('[anulación compra]', diffSnapshots(before, snap3));
    expect(snap3.stockMain).toBe(before.stockMain);       // MAIN descargado
    expect(snap3.stockReception).toBe(before.stockReception + 10); // repuesto a RECEPTION
    assertQuantityEqualsBuckets(snap3, 'tras anular compra');
    const cxp: any = await (await db()).collection('cxp').findOne({ purchase: compra.id });
    if (cxp) expect(cxp.status).toBe('cancelled');
  });
});
