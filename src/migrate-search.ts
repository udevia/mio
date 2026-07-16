import payload from 'payload';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config({
  path: path.resolve(__dirname, '../.env'),
});

const migrateSearchTitle = async () => {
  console.log('Iniciando migración de campo searchTitle...');
  
  await payload.init({
    secret: process.env.PAYLOAD_SECRET || 'YOUR_SECRET_HERE',
    mongoURL: process.env.MONGODB_URI || 'mongodb://127.0.0.1/webloan',
    local: true,
  });

  const products = await payload.find({
    collection: 'productos',
    limit: 10000,
  });

  console.log(`Procesando ${products.docs.length} productos...`);

  for (const doc of products.docs) {
    if (doc.title) {
      await payload.update({
        collection: 'productos',
        id: doc.id,
        data: {
          searchTitle: doc.title.toLowerCase(),
        },
      });
    }
  }

  console.log('Migración completada.');
  process.exit(0);
};

migrateSearchTitle();
