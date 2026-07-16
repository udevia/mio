require('dotenv').config();
const payload = require('payload');

const start = async () => {
  await payload.init({
    secret: process.env.PAYLOAD_SECRET,
    mongoURL: process.env.MONGODB_URI,
    local: true,
  });

  const productId = '69344b70a08cf95d360c873c';
  const qty = 15;
  const invoiceNumber = '0042172';
  const lotNumber = '1086815H4';
  const expiryDate = '2026-12-13T00:00:00.000+00:00';
  
  console.log('Generando movimiento IN en MAIN...');
  try {
    await payload.create({
      collection: 'inventory-movements',
      data: {
        product: productId,
        type: 'in',
        concept: 'purchase',
        quantity: qty,
        referenceDocument: `Compra: ${invoiceNumber} (Reparación)`,
        lotNumber: lotNumber,
        expiryDate: expiryDate,
        notes: `Reparación: Entrada por factura de compra que falló inicialmente.`,
        warehouse: 'MAIN'
      }
    });
    console.log('✅ Movimiento IN creado.');
  } catch (err) {
    console.error('❌ Error en IN:', err.message);
  }

  console.log('Generando movimiento OUT en RECEPTION (Traspaso implicito)...');
  try {
    await payload.create({
      collection: 'inventory-movements',
      data: {
        product: productId,
        type: 'out',
        warehouse: 'RECEPTION',
        concept: 'transfer',
        quantity: qty,
        lotNumber: lotNumber,
        referenceDocument: `Facturación OC: ${invoiceNumber} (Reparación)`,
        notes: `Reparación: Descargo de Recepción para paso a Sala.`,
      }
    });
    console.log('✅ Movimiento OUT creado.');
  } catch (err) {
    console.error('❌ Error en OUT:', err.message);
  }

  console.log('Actualizando Costos del producto maestro...');
  const update = {
     $set: { lastPurchaseCost: 15.8, price: 16.78, profitMargin: 6.21 },
     $addToSet: { supplier: '69c3d424cdb314780bd634c6' }
  };
  const productModel = payload.collections['productos'].Model;
  
  try {
     await productModel.updateOne({ _id: productId }, update);
  } catch(e) {
     const forceUpdate = { $set: { lastPurchaseCost: 15.8, price: 16.78, profitMargin: 6.21, supplier: ['69c3d424cdb314780bd634c6'] } };
     await productModel.updateOne({ _id: productId }, forceUpdate);
  }
  console.log('✅ Costos actualizados.');
  
  console.log('¡Listo! Reparación completada.');
  process.exit(0);
};

start();
