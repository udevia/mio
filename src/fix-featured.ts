import payload from 'payload';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config({
  path: path.resolve(__dirname, '../.env'),
});

const fixFeatured = async () => {
  console.log('Iniciando reparación de campo featured...');
  
  await payload.init({
    secret: process.env.PAYLOAD_SECRET || 'YOUR_SECRET_HERE',
    mongoURL: process.env.MONGODB_URI || 'mongodb://127.0.0.1/webloan',
    local: true,
  });

  const products = await payload.find({
    collection: 'productos',
    where: {
      featured: {
        exists: false,
      },
    },
    limit: 10000,
  });

  console.log(`Encontrados ${products.docs.length} productos sin el campo featured.`);

  for (const doc of products.docs) {
    await payload.update({
      collection: 'productos',
      id: doc.id,
      data: {
        featured: false,
      },
    });
  }

  const productsNull = await payload.find({
    collection: 'productos',
    where: {
      featured: {
        equals: null,
      },
    },
    limit: 10000,
  });

  console.log(`Encontrados ${productsNull.docs.length} productos con featured: null.`);

  for (const doc of productsNull.docs) {
    await payload.update({
      collection: 'productos',
      id: doc.id,
      data: {
        featured: false,
      },
    });
  }

  console.log('Reparación completada.');
  process.exit(0);
};

fixFeatured();
