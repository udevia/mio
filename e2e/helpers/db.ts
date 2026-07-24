import mongoose from 'mongoose';

// Conexión directa a la BD local de pruebas. Las aserciones de los specs leen
// el estado REAL de Mongo antes/después de cada flujo de pantalla.
const MONGO_URL = process.env.E2E_MONGO_URL || 'mongodb://127.0.0.1:27017/backend-loan';

let connected = false;

export async function db() {
  if (!connected) {
    mongoose.set('strictQuery', false);
    await mongoose.connect(MONGO_URL);
    connected = true;
  }
  return mongoose.connection.db;
}

export async function closeDb() {
  if (connected) {
    await mongoose.disconnect();
    connected = false;
  }
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;
const oid = (id: any) => (typeof id === 'string' ? new mongoose.Types.ObjectId(id) : id);

export interface ProductSnapshot {
  quantity: number;
  stockMain: number;
  stockReception: number;
  stockShowroom: number;
  stockDamaged: number;
  bucketSum: number;
  sumLotsPorAlmacen: Record<string, number>;
  lots: Array<{ lotNumber: string; warehouse: string; quantity: number }>;
  movimientos: number;
}

export async function productByCode(code: string) {
  return (await db()).collection('productos').findOne({ code });
}

// Foto completa del estado de inventario de un producto: buckets del doc,
// suma de lotes por almacén y cantidad de movimientos en el Kardex.
export async function snapshotProduct(productId: any): Promise<ProductSnapshot> {
  const d = await db();
  const _id = oid(productId);
  const prod: any = await d.collection('productos').findOne({ _id });
  if (!prod) throw new Error(`snapshotProduct: producto ${productId} no existe`);
  // Payload guarda algunas relaciones como string y otras como ObjectId: cubrir ambas.
  const productRef = { $in: [_id, String(productId)] };
  const lots = await d.collection('inventory-lots').find({ product: productRef }).toArray();
  const movimientos = await d.collection('inventory-movements').countDocuments({ product: productRef });

  const sumLotsPorAlmacen: Record<string, number> = {};
  for (const l of lots as any[]) {
    const wh = l.warehouse || 'MAIN';
    sumLotsPorAlmacen[wh] = round4((sumLotsPorAlmacen[wh] || 0) + (Number(l.quantity) || 0));
  }

  const snap: ProductSnapshot = {
    quantity: round4(Number(prod.quantity) || 0),
    stockMain: round4(Number(prod.stockMain) || 0),
    stockReception: round4(Number(prod.stockReception) || 0),
    stockShowroom: round4(Number(prod.stockShowroom) || 0),
    stockDamaged: round4(Number(prod.stockDamaged) || 0),
    bucketSum: 0,
    sumLotsPorAlmacen,
    lots: (lots as any[]).map((l) => ({ lotNumber: l.lotNumber, warehouse: l.warehouse || 'MAIN', quantity: round4(Number(l.quantity) || 0) })),
    movimientos,
  };
  snap.bucketSum = round4(snap.stockMain + snap.stockReception + snap.stockShowroom + snap.stockDamaged);
  return snap;
}

// Invariante #1 del sistema: el total del producto es la suma de sus buckets.
export function assertQuantityEqualsBuckets(snap: ProductSnapshot, label: string) {
  if (round4(snap.quantity) !== snap.bucketSum) {
    throw new Error(
      `[INVARIANTE ROTO] ${label}: quantity=${snap.quantity} != suma de buckets=${snap.bucketSum} ` +
      `(MAIN=${snap.stockMain} REC=${snap.stockReception} SHOW=${snap.stockShowroom} DAM=${snap.stockDamaged})`
    );
  }
}

// Invariante #2 (aplica cuando TODO el stock del almacén entró con lote):
// bucket del almacén == suma de sus lotes.
export function assertBucketEqualsLots(snap: ProductSnapshot, warehouse: 'MAIN' | 'RECEPTION' | 'SHOWROOM' | 'DAMAGED', label: string) {
  const bucketField = { MAIN: 'stockMain', RECEPTION: 'stockReception', SHOWROOM: 'stockShowroom', DAMAGED: 'stockDamaged' }[warehouse] as keyof ProductSnapshot;
  const bucket = round4(Number(snap[bucketField]) || 0);
  const lotsSum = round4(snap.sumLotsPorAlmacen[warehouse] || 0);
  if (bucket !== lotsSum) {
    throw new Error(`[INVARIANTE ROTO] ${label}: bucket ${warehouse}=${bucket} != suma de lotes=${lotsSum} (lotes: ${JSON.stringify(snap.lots.filter(l => l.warehouse === warehouse))})`);
  }
}

// Reconciliación ERP: reconstruye los buckets esperados sumando TODOS los
// movimientos del Kardex (quantity va con signo) y los compara con los buckets
// reales del producto. Es la prueba de que el ledger y el stock no divergieron.
export async function reconcileFromKardex(productId: any, label: string): Promise<Record<string, number>> {
  const d = await db();
  const _id = oid(productId);
  const productRef = { $in: [_id, String(productId)] };
  const movs = await d.collection('inventory-movements').find({ product: productRef }).toArray();

  const expected: Record<string, number> = { MAIN: 0, RECEPTION: 0, SHOWROOM: 0, DAMAGED: 0 };
  for (const m of movs as any[]) {
    const wh = m.warehouse || 'MAIN';
    expected[wh] = round4((expected[wh] || 0) + (Number(m.quantity) || 0)); // quantity ya viene con signo
  }
  const expectedTotal = round4(Object.values(expected).reduce((a, b) => a + b, 0));

  const prod: any = await d.collection('productos').findOne({ _id });
  const buckets = {
    MAIN: round4(Number(prod.stockMain) || 0),
    RECEPTION: round4(Number(prod.stockReception) || 0),
    SHOWROOM: round4(Number(prod.stockShowroom) || 0),
    DAMAGED: round4(Number(prod.stockDamaged) || 0),
  };
  for (const wh of Object.keys(expected)) {
    if (expected[wh] !== (buckets as any)[wh]) {
      throw new Error(`[RECONCILIACIÓN ROTA] ${label}: bucket ${wh} real=${(buckets as any)[wh]} != suma Kardex=${expected[wh]}`);
    }
  }
  if (round4(Number(prod.quantity) || 0) !== expectedTotal) {
    throw new Error(`[RECONCILIACIÓN ROTA] ${label}: quantity real=${prod.quantity} != suma Kardex total=${expectedTotal}`);
  }
  return expected;
}

export function diffSnapshots(before: ProductSnapshot, after: ProductSnapshot): string {
  return [
    `quantity: ${before.quantity} -> ${after.quantity}`,
    `MAIN: ${before.stockMain} -> ${after.stockMain}`,
    `RECEPTION: ${before.stockReception} -> ${after.stockReception}`,
    `lotes: ${JSON.stringify(before.sumLotsPorAlmacen)} -> ${JSON.stringify(after.sumLotsPorAlmacen)}`,
    `movimientos: ${before.movimientos} -> ${after.movimientos}`,
  ].join(' | ');
}
