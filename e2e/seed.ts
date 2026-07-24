/**
 * Seed idempotente para la suite e2e.
 *
 * - Crea (si no existen) el admin e2e, un proveedor y 3 productos de prueba.
 * - Limpia TODO artefacto e2e de corridas anteriores (movimientos, lotes,
 *   documentos y órdenes que toquen los productos E2E-*) y deja su stock en 0,
 *   para que cada corrida arranque de un estado conocido.
 *
 * Corre con: yarn e2e:seed  (PAYLOAD_CONFIG_PATH=src/payload.config.ts ts-node e2e/seed.ts)
 * Solo apunta a la BD local (E2E_MONGO_URL, default mongodb://127.0.0.1:27017/backend-loan).
 */
import payload from 'payload';
import dotenv from 'dotenv';

dotenv.config();

const MONGO_URL = process.env.E2E_MONGO_URL || 'mongodb://127.0.0.1:27017/backend-loan';
const ADMIN_EMAIL = 'e2e-admin@test.local';
const ADMIN_PASSWORD = 'E2ePass123!';
const PRODUCT_CODES = ['E2E-SIMPLE', 'E2E-BULTO', 'E2E-UNIT'];

async function main() {
  if (!/127\.0\.0\.1|localhost/.test(MONGO_URL)) {
    throw new Error(`Seguridad: el seed e2e solo corre contra Mongo local. E2E_MONGO_URL=${MONGO_URL}`);
  }

  await payload.init({
    secret: process.env.PAYLOAD_SECRET || 'e2e-secret',
    mongoURL: MONGO_URL,
    local: true,
  });

  // ── 1. Admin e2e con rol super-admin ────────────────────────────────────────
  const roles = await payload.find({ collection: 'roles' as any, where: { isSuperAdmin: { equals: true } }, limit: 1, overrideAccess: true });
  const role = roles.docs[0];
  if (!role) throw new Error('No existe un rol super-admin en la BD local.');

  const admins = await payload.find({ collection: 'admins', where: { email: { equals: ADMIN_EMAIL } }, limit: 1, overrideAccess: true });
  if (!admins.docs.length) {
    await payload.create({
      collection: 'admins',
      overrideAccess: true,
      data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD, name: 'E2E Admin', role: role.id } as any,
    });
    console.log(`[seed] Admin ${ADMIN_EMAIL} creado.`);
  }

  // ── 2. Proveedor e2e ────────────────────────────────────────────────────────
  let supplier = (await payload.find({ collection: 'proveedores' as any, where: { name: { equals: 'E2E Proveedor' } }, limit: 1, overrideAccess: true })).docs[0];
  if (!supplier) {
    supplier = await payload.create({
      collection: 'proveedores' as any,
      overrideAccess: true,
      data: { name: 'E2E Proveedor', docNumber: 'J-E2E-000001' } as any,
    });
    console.log('[seed] Proveedor e2e creado.');
  }

  // ── 3. Productos e2e ────────────────────────────────────────────────────────
  const baseProduct = {
    descripcion: 'Producto exclusivo de la suite e2e. No usar.',
    price: 10,
    lastPurchaseCost: 5,
    inventoryStatus: 'active',
    allowDecimals: false,
    supplier: [supplier.id],
  };

  const ensureProduct = async (data: any) => {
    const found = (await payload.find({ collection: 'productos', where: { code: { equals: data.code } }, limit: 1, overrideAccess: true })).docs[0];
    if (found) return found;
    const created = await payload.create({ collection: 'productos', overrideAccess: true, data: { ...baseProduct, ...data } as any });
    console.log(`[seed] Producto ${data.code} creado.`);
    return created;
  };

  const simple = await ensureProduct({ title: 'E2E Producto Simple', sku: 'E2E-SIMPLE', code: 'E2E-SIMPLE' });
  const bulto = await ensureProduct({ title: 'E2E Bulto x12', sku: 'E2E-BULTO', code: 'E2E-BULTO', unitsPerBulto: 12, price: 100, lastPurchaseCost: 60 });
  const unit = await ensureProduct({ title: 'E2E Unidad (detal)', sku: 'E2E-UNIT', code: 'E2E-UNIT', bultoVariant: bulto.id, unitsPerBulto: 12 });

  // ── 4. Limpieza de artefactos de corridas anteriores ───────────────────────
  const ids = [simple.id, bulto.id, unit.id].map(String);
  const anyPayload = payload as any;
  const M = (slug: string) => anyPayload.collections[slug].Model;
  const oids = ids; // mongoose castea strings a ObjectId en queries

  const orders = await M('ordenes').find({ 'products.product': { $in: oids } }, { _id: 1 }).lean();
  const orderIds = orders.map((o: any) => o._id);

  const results = await Promise.all([
    M('inventory-movements').deleteMany({ product: { $in: oids } }),
    M('inventory-lots').deleteMany({ product: { $in: oids } }),
    M('ordenes').deleteMany({ _id: { $in: orderIds } }),
    M('cxc').deleteMany({ order: { $in: orderIds } }),
    M('purchase-orders').deleteMany({ $or: [{ 'items.product': { $in: oids } }, { poNumber: /^E2E-/ }] }),
    M('receptions').deleteMany({ $or: [{ 'items.product': { $in: oids } }, { receptionNumber: /^E2E-/ }] }),
    M('compras').deleteMany({ $or: [{ 'items.product': { $in: oids } }, { invoiceNumber: /^E2E-/ }] }),
    M('inventory-adjustments').deleteMany({ 'items.product': { $in: oids } }),
    M('internal-transfers').deleteMany({ 'items.product': { $in: oids } }),
    M('transformation-orders').deleteMany({ $or: [{ 'items.unitProduct': { $in: oids } }, { 'items.bulkProduct': { $in: oids } }] }),
  ]);
  console.log('[seed] Limpieza:', results.map((r: any) => r.deletedCount).join(','));

  await M('productos').updateMany(
    { _id: { $in: oids } },
    { $set: { stockMain: 0, stockReception: 0, stockShowroom: 0, stockDamaged: 0, quantity: 0, kardexSequence: 0, inventoryReverted: false } }
  );
  // Resetear el precio maestro a valores conocidos: una facturación de compra puede
  // haberlo movido en una corrida previa, y los specs venden a precio fijo (la barrera
  // de venta exige que el carrito coincida con el precio actual del producto).
  await M('productos').updateOne({ _id: simple.id }, { $set: { price: 10, lastPurchaseCost: 5 } });
  await M('productos').updateOne({ _id: bulto.id }, { $set: { price: 100, lastPurchaseCost: 60 } });
  await M('productos').updateOne({ _id: unit.id }, { $set: { price: 10, lastPurchaseCost: 5 } });

  console.log('[seed] Listo. Productos e2e:', ids.join(', '));
  process.exit(0);
}

main().catch((err) => {
  console.error('[seed] ERROR:', err);
  process.exit(1);
});
