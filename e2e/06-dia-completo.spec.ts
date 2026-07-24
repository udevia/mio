import { test, expect } from '@playwright/test';
import { adminToken, authHeaders, activeExchangeId, createDoc, updateDoc } from './helpers/api';
import { productByCode, snapshotProduct, assertQuantityEqualsBuckets, reconcileFromKardex, diffSnapshots, closeDb, db } from './helpers/db';

const FACTURADO_ID = '6938caf5d53520e0e78eb852';
const ANULADO_ID = '6938cb05d53520e0e78eb86f';

/**
 * SIMULACIÓN DE UN DÍA DE ALMACÉN — arranca del sugerido inteligente y encadena
 * el ciclo real completo contra la BD, verificando en CADA paso el invariante
 * quantity==buckets y, al cierre, la reconciliación total contra el Kardex
 * (stock reconstruido desde los movimientos == buckets == lotes).
 *
 * Guion del día:
 *   1. Consultar el sugerido inteligente.
 *   2. Comprar lo sugerido → OC (bulto y producto simple).
 *   3. Recibir la mercancía (recepción con lotes) → RECEPTION.
 *   4. Facturar la compra → RECEPTION pasa a MAIN.
 *   5. Transformar parte de los bultos en unidades detal.
 *   6. Vender durante el día (varias órdenes, uno cancela).
 *   7. Registrar una merma (ajuste) y un traspaso a showroom.
 *   8. Cierre: reconciliar los 3 productos contra el Kardex.
 */
test.describe('Día completo de almacén (sim end-to-end)', () => {
  let token: string;
  let exchangeId: string;
  let supplierId: string;
  let simpleId: string, bultoId: string, unitId: string;

  test.beforeAll(async ({ request }) => {
    token = await adminToken(request);
    exchangeId = await activeExchangeId(request, token);
    simpleId = String((await productByCode('E2E-SIMPLE'))!._id);
    bultoId = String((await productByCode('E2E-BULTO'))!._id);
    unitId = String((await productByCode('E2E-UNIT'))!._id);
    const d = await db();
    supplierId = String((await d.collection('proveedores').findOne({ name: 'E2E Proveedor' }))!._id);
    // Aislar la sim del día del estado que dejaron specs previos: partir de cero real
    // (stock, lotes, kardex y OCs abiertas) para sus 3 productos. Así el sugerido
    // refleja solo la demanda que genera esta sim y la reconciliación es autocontenida.
    const oids = [simpleId, bultoId, unitId];
    const idObjs = oids.map((x) => new (require('mongoose').Types.ObjectId)(x));
    await d.collection('purchase-orders').deleteMany({ 'items.product': { $in: oids } });
    await d.collection('inventory-movements').deleteMany({ product: { $in: [...oids, ...idObjs] } });
    await d.collection('inventory-lots').deleteMany({ product: { $in: [...oids, ...idObjs] } });
    await d.collection('productos').updateMany(
      { _id: { $in: idObjs } },
      { $set: { stockMain: 0, stockReception: 0, stockShowroom: 0, stockDamaged: 0, quantity: 0, kardexSequence: 0, inventoryReverted: false } }
    );
  });

  // Vender leyendo el precio FRESCO del producto (la facturación de compra puede
  // cambiarlo; la barrera rechaza si el carrito no coincide con el precio actual).
  const sell = async (request: any, items: Array<{ id: string; qty: number }>) => {
    const d = await db();
    let total = 0;
    const products = [];
    for (const { id, qty } of items) {
      const prod: any = await d.collection('productos').findOne({ _id: new (require('mongoose').Types.ObjectId)(id) });
      const p = String(prod.price);
      total += qty * Number(p);
      products.push({ product: [id], quantity: String(qty), price: p });
    }
    return createDoc(request, token, 'ordenes', {
      status: FACTURADO_ID, exchange: exchangeId, total: String(total),
      products, paymentCash: [{ amount: total, currency: 'USD' }],
    });
  };

  test.afterAll(async () => { await closeDb(); });

  test('un día: sugerido → compra → recepción → facturación → transformación → ventas → ajustes → cierre reconciliado', async ({ request }) => {
    const day = `DIA-${Date.now() % 1000000}`;

    // Estado inicial (los 3 productos arrancan en 0 por el seed)
    const start = {
      simple: await snapshotProduct(simpleId),
      bulto: await snapshotProduct(bultoId),
      unit: await snapshotProduct(unitId),
    };

    // ── 1. Generar demanda histórica y leer el sugerido ──────────────────────
    // Sembramos algo de stock y lo vendemos para que el sugerido dé > 0.
    for (const [id, qty] of [[simpleId, 40], [bultoId, 20]] as const) {
      const adj = await createDoc(request, token, 'inventory-adjustments', {
        type: 'increase_adjustment', status: 'draft', warehouse: 'MAIN',
        date: new Date().toISOString(), notes: `${day}: stock semilla`,
        items: [{ product: id, quantity: qty }],
      });
      await updateDoc(request, token, 'inventory-adjustments', adj.id, { status: 'completed' });
    }
    // Vender todo para dejar disponibilidad en 0 → sugerido positivo
    await sell(request, [{ id: simpleId, qty: 40 }, { id: bultoId, qty: 20 }]);

    const sugRes = await request.get('/api/purchases/suggestion?days=30&leadTime=7&showAll=true', { headers: authHeaders(token) });
    expect(sugRes.ok()).toBeTruthy();
    const suggestions = (await sugRes.json()).suggestions;
    const sugSimple = suggestions.find((s: any) => s.code === 'E2E-SIMPLE');
    const sugBulto = suggestions.find((s: any) => s.code === 'E2E-BULTO');
    expect(sugSimple?.suggested, 'el sugerido de E2E-SIMPLE debe ser > 0').toBeGreaterThan(0);
    expect(sugBulto?.suggested).toBeGreaterThan(0);
    console.log(`[1. sugerido] simple=${sugSimple.suggested} bulto=${sugBulto.suggested}`);

    // Compramos un poco más de lo sugerido para tener stock del día
    const buySimple = sugSimple.suggested + 50;
    const buyBulto = sugBulto.suggested + 30;

    // ── 2. Orden de compra ───────────────────────────────────────────────────
    const po = await createDoc(request, token, 'purchase-orders', {
      poNumber: `${day}-OC`, supplier: supplierId, status: 'sent', date: new Date().toISOString(),
      items: [
        { product: simpleId, quantity: buySimple, estimatedCost: 5 },
        { product: bultoId, quantity: buyBulto, estimatedCost: 60 },
      ],
    });
    console.log(`[2. OC] compra simple=${buySimple} bulto=${buyBulto}`);

    // ── 3. Recepción con lotes → RECEPTION ────────────────────────────────────
    const rc = await createDoc(request, token, 'receptions', {
      receptionNumber: `${day}-RC`, date: new Date().toISOString(), status: 'draft', purchaseOrder: [po.id],
      items: [
        { product: simpleId, sourcePurchaseOrder: po.id, quantityExpected: buySimple, quantityReceived: buySimple, price: 5, lotNumber: `${day}-LS`, expiryDate: '2027-12-01' },
        { product: bultoId, sourcePurchaseOrder: po.id, quantityExpected: buyBulto, quantityReceived: buyBulto, price: 60, lotNumber: `${day}-LB`, expiryDate: '2027-12-01' },
      ],
    });
    expect((await updateDoc(request, token, 'receptions', rc.id, { status: 'completed' })).ok).toBeTruthy();
    let sSimple = await snapshotProduct(simpleId), sBulto = await snapshotProduct(bultoId);
    expect(sSimple.stockReception).toBe(start.simple.stockReception + buySimple);
    expect(sBulto.stockReception).toBe(start.bulto.stockReception + buyBulto);
    assertQuantityEqualsBuckets(sSimple, 'recepción simple');
    assertQuantityEqualsBuckets(sBulto, 'recepción bulto');
    console.log('[3. recepción]', diffSnapshots(start.bulto, sBulto));

    // ── 4. Facturar la compra → RECEPTION pasa a MAIN ─────────────────────────
    const compra = await createDoc(request, token, 'compras', {
      invoiceNumber: `${day}-F`, supplier: supplierId, date: new Date().toISOString(), status: 'draft',
      warehouse: 'MAIN', paymentCondition: 'credito', receptionSource: rc.id,
      items: [
        { product: simpleId, quantity: buySimple, unitCost: 5, lotNumber: `${day}-LS`, tasaIva: '16', esGravable: true },
        { product: bultoId, quantity: buyBulto, unitCost: 60, lotNumber: `${day}-LB`, tasaIva: '16', esGravable: true },
      ],
    });
    expect((await updateDoc(request, token, 'compras', compra.id, { status: 'completed' })).ok).toBeTruthy();
    sSimple = await snapshotProduct(simpleId); sBulto = await snapshotProduct(bultoId);
    expect(sSimple.stockMain).toBe(start.simple.stockMain + buySimple);
    expect(sBulto.stockMain).toBe(start.bulto.stockMain + buyBulto);
    expect(sSimple.stockReception).toBe(start.simple.stockReception);
    assertQuantityEqualsBuckets(sSimple, 'facturación simple');
    assertQuantityEqualsBuckets(sBulto, 'facturación bulto');
    console.log('[4. facturación → MAIN]', diffSnapshots(start.bulto, sBulto));

    // ── 5. Transformar 10 bultos en unidades (10 x 12 = 120 unidades) ─────────
    const transRes = await request.post('/api/inventory-transformation/execute', {
      headers: authHeaders(token),
      data: { transformations: [{ bulkId: bultoId, unitId, qtyToTransform: 10, unitsPerBulto: 12 }] },
    });
    expect(transRes.ok(), await transRes.text()).toBeTruthy();
    sBulto = await snapshotProduct(bultoId); let sUnit = await snapshotProduct(unitId);
    expect(sBulto.stockMain).toBe(start.bulto.stockMain + buyBulto - 10);
    expect(sUnit.stockMain).toBe(start.unit.stockMain + 120);
    assertQuantityEqualsBuckets(sBulto, 'transformación bulto');
    assertQuantityEqualsBuckets(sUnit, 'transformación unidad');
    console.log('[5. transformación] bulto -10, unidad +120');

    // ── 6. Ventas del día (varias, una se cancela) ────────────────────────────
    const ventas: string[] = [];
    for (const qty of [15, 8, 12]) {
      const o = await sell(request, [{ id: simpleId, qty }]);
      ventas.push(o.id);
    }
    // Vender unidades detal también
    await sell(request, [{ id: unitId, qty: 30 }]);
    // Cancelar la segunda venta (repone 8)
    expect((await updateDoc(request, token, 'ordenes', ventas[1], { status: ANULADO_ID })).ok).toBeTruthy();

    sSimple = await snapshotProduct(simpleId); sUnit = await snapshotProduct(unitId);
    // simple: +buySimple -15 -8 -12 +8(cancel) = +buySimple -27
    expect(sSimple.stockMain).toBe(start.simple.stockMain + buySimple - 27);
    expect(sUnit.stockMain).toBe(start.unit.stockMain + 120 - 30);
    assertQuantityEqualsBuckets(sSimple, 'ventas simple');
    assertQuantityEqualsBuckets(sUnit, 'ventas unidad');
    console.log('[6. ventas] simple neto -27 (una cancelada), unidad -30');

    // ── 7. Merma (ajuste out) y traspaso a showroom ───────────────────────────
    const merma = await createDoc(request, token, 'inventory-adjustments', {
      type: 'shrinkage', status: 'draft', warehouse: 'MAIN', date: new Date().toISOString(),
      notes: `${day}: merma por daño`, items: [{ product: simpleId, quantity: 3 }],
    });
    expect((await updateDoc(request, token, 'inventory-adjustments', merma.id, { status: 'completed' })).ok).toBeTruthy();

    const traspaso = await createDoc(request, token, 'internal-transfers', {
      fromWarehouse: 'MAIN', toWarehouse: 'SHOWROOM', status: 'draft', date: new Date().toISOString(),
      items: [{ product: simpleId, quantity: 5 }],
    });
    expect((await updateDoc(request, token, 'internal-transfers', traspaso.id, { status: 'completed' })).ok).toBeTruthy();

    sSimple = await snapshotProduct(simpleId);
    expect(sSimple.stockMain).toBe(start.simple.stockMain + buySimple - 27 - 3 - 5);
    expect(sSimple.stockShowroom).toBe(start.simple.stockShowroom + 5);
    assertQuantityEqualsBuckets(sSimple, 'merma+traspaso simple');
    console.log('[7. merma -3, traspaso 5 a showroom]');

    // ── 8. CIERRE: reconciliación total contra el Kardex ──────────────────────
    const recSimple = await reconcileFromKardex(simpleId, 'CIERRE simple');
    const recBulto = await reconcileFromKardex(bultoId, 'CIERRE bulto');
    const recUnit = await reconcileFromKardex(unitId, 'CIERRE unidad');
    console.log('[8. CIERRE reconciliado] simple:', JSON.stringify(recSimple));
    console.log('[8. CIERRE reconciliado] bulto :', JSON.stringify(recBulto));
    console.log('[8. CIERRE reconciliado] unidad:', JSON.stringify(recUnit));

    // Invariante final producto↔lotes: TODO el stock (incluido el que entró por
    // ajuste/balance) debe estar respaldado por lotes. bucket MAIN == suma de lotes MAIN.
    for (const [name, id] of [['simple', simpleId], ['bulto', bultoId], ['unit', unitId]] as const) {
      const snap = await snapshotProduct(id);
      for (const wh of ['MAIN', 'RECEPTION', 'SHOWROOM', 'DAMAGED'] as const) {
        const bucket = { MAIN: snap.stockMain, RECEPTION: snap.stockReception, SHOWROOM: snap.stockShowroom, DAMAGED: snap.stockDamaged }[wh];
        const lotes = snap.sumLotsPorAlmacen[wh] || 0;
        console.log(`[8. lotes ${name} ${wh}] bucket=${bucket} lotes=${lotes}`);
        expect(bucket, `${name}/${wh}: bucket debe cuadrar con la suma de lotes`).toBe(lotes);
      }
    }
  });
});
