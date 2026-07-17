// Archivo temporal para importar tu catálogo actual
import mongoose from 'mongoose';
// Aquí importarías tu modelo real de Mongoose
import Producto from './models/Producto.js'; 

async function migrarCatalogo() {
  try {
    // 1. Conectamos a tu base de datos actual (MongoDB)
    await mongoose.connect('tu_cadena_de_conexion_mongo');
    
    // 2. Conectamos a Meilisearch
    const meiliModule = await import('meilisearch');
    const MeilisearchClass = meiliModule.Meilisearch || meiliModule.MeiliSearch || meiliModule.default;
    const client = new MeilisearchClass({
      host: 'http://127.0.0.1:7700',
      apiKey: 'TU_CONTRASEÑA_REAL'
    });
    const index = client.index('catalogo_mayorista');

    console.log('Obteniendo productos de la base de datos...');
    
    // 3. Traemos todos tus productos reales
    const productosMongo = await Producto.find({});
    
    // 4. TRUCO CLAVE: Mapeamos los datos para adaptarlos a Meilisearch
    const productosParaMeili = productosMongo.map(prod => ({
      id: prod._id.toString(), // Convertimos el _id de Mongo a string y le quitamos el guion bajo
      nombre: prod.nombre,
      etiquetas: prod.etiquetas, // o la categoría que uses
      precio: prod.precio,
      // ...cualquier otro campo que quieras mostrar en los resultados
    }));

    console.log(`Enviando ${productosParaMeili.length} productos a la IA...`);

    // 5. Los enviamos en un solo bloque
    const respuesta = await index.addDocuments(productosParaMeili);
    console.log('¡Migración exitosa! Ticket:', respuesta);

    process.exit(0);
  } catch (error) {
    console.error('Error en la migración:', error);
    process.exit(1);
  }
}

migrarCatalogo();