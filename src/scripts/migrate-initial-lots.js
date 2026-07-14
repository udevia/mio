const { MongoClient, ObjectId } = require('mongodb');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });

async function migrate() {
  let uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('No MONGODB_URI found in .env');
    return;
  }

  // Ajuste de IP: Si estamos en local usamos la IP externa, si estamos en el servidor usamos 127.0.0.1
  const isServer = process.platform === 'linux'; 
  if (!isServer) {
    uri = uri.replace('127.0.0.1', '15.235.48.232');
  }

  const client = new MongoClient(uri);
  try {
    await client.connect();
    const db = client.db();
    const productsColl = db.collection('productos');
    const lotsColl = db.collection('inventory-lots');

    console.log('--- Iniciando Migración de Lote Inicial (FEFO) ---');
    
    // Fecha de vencimiento: 30 días a partir de hoy
    const expiryDate = new Date();
    expiryDate.setDate(expiryDate.getDate() + 30);

    const products = await productsColl.find({ quantity: { $gt: 0 } }).toArray();
    console.log(`Encontrados ${products.length} productos con stock positivo.`);

    let createdCount = 0;
    const warehouses = ['stockMain', 'stockReception', 'stockShowroom', 'stockDamaged'];
    const warehouseMap = {
      'stockMain': 'MAIN',
      'stockReception': 'RECEPTION',
      'stockShowroom': 'SHOWROOM',
      'stockDamaged': 'DAMAGED'
    };

    for (const prod of products) {
      for (const field of warehouses) {
        const qty = Number(prod[field]) || 0;
        if (qty > 0) {
          const warehouseName = warehouseMap[field];
          
          // Verificar si ya existe (para evitar duplicidad si se corre dos veces)
          const existing = await lotsColl.findOne({
            product: prod._id,
            lotNumber: 'INICIAL',
            warehouse: warehouseName
          });

          if (!existing) {
            await lotsColl.insertOne({
              product: prod._id,
              lotNumber: 'INICIAL',
              expiryDate: expiryDate,
              warehouse: warehouseName,
              quantity: qty,
              isInitial: true,
              createdAt: new Date(),
              updatedAt: new Date(),
              __v: 0
            });
            createdCount++;
          }
        }
      }
    }

    console.log(`Migración completada. ${createdCount} registros de lotes individuales creados.`);
    console.log('--- Fin de Migración ---');
  } catch (err) {
    console.error('Error durante la migración:', err);
  } finally {
    await client.close();
  }
}

migrate();
