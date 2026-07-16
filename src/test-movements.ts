import payload from 'payload';
import path from 'path';

require('dotenv').config();

const test = async () => {
  await payload.init({
    secret: process.env.PAYLOAD_SECRET,
    mongoURL: process.env.MONGODB_URI,
    local: true,
  });

  const movements = await payload.find({
    collection: 'inventory-movements',
    limit: 10,
    sort: '-createdAt'
  });

  console.log('--- ÚLTIMOS 10 MOVIMIENTOS ---');
  movements.docs.forEach(m => {
    console.log(`ID: ${m.id}, Concepto: ${m.concept}, Tipo: ${m.type}, Cantidad: ${m.quantity}, Prev: ${m.previousStock}, Next: ${m.newStock}`);
  });

  const oldMovements = await payload.find({
    collection: 'inventory-movements',
    limit: 10,
    sort: 'createdAt'
  });

  console.log('--- PRIMEROS 10 MOVIMIENTOS (LEGACY) ---');
  oldMovements.docs.forEach(m => {
    console.log(`ID: ${m.id}, Concepto: ${m.concept}, Tipo: ${m.type}, Cantidad: ${m.quantity}, Prev: ${m.previousStock}, Next: ${m.newStock}`);
  });

  process.exit(0);
};

test();
