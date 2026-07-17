// Archivo: /home/remoto/webloan/front_back/backend/migrar-meili.ts
import payload from 'payload';
import dotenv from 'dotenv';
import path from 'path'; 
// Cargamos variables de entorno para Payload
dotenv.config();

async function run() {
  try {
    // EL TRUCO NINJA: Escondemos el import() de la vista de ts-node
    const dynamicImport = new Function('modulePath', 'return import(modulePath)');
    const meiliModule = await dynamicImport('meilisearch');
    const MeilisearchClass = meiliModule.Meilisearch || meiliModule.MeiliSearch || meiliModule.default;

    const meiliClient = new MeilisearchClass({
      host: 'http://127.0.0.1:7700',
      apiKey: 'Panda*Milei*2030*lg*black*7005868*cijl', // Reemplaza esto con tu clave maestra
    });

    // 2. Inicializamos Payload en modo script
    await payload.init({
      secret: process.env.PAYLOAD_SECRET || 'd650c152d4ae1f99bc4cf5a1',
      mongoURL: process.env.MONGODB_URI || 'mongodb://supergod:7V4ykaFlQA0tu3oQ$7*dPXrkA@127.0.0.1:27017/backend-loan',
      local: true,
    });

    console.log('Obteniendo catálogo de productos...');

    // 3. Traemos TODOS los productos
    const { docs: productos } = await payload.find({
      collection: 'productos',
      limit: 10000, 
      depth: 1, 
    });

    // 4. Mapeamos los datos al formato que espera nuestro índice
    const productosParaMeili = productos.map((prod: any) => {
      const nombresEtiquetas = prod.tags && Array.isArray(prod.tags) 
        ? prod.tags.map((t: any) => t.title || t.name || t.id).join(', ') 
        : '';

      return {
        id: prod.id, 
        nombre: prod.title,
        descripcion: prod.descripcion,
        precio: prod.price,
        etiquetas: nombresEtiquetas,
        sku: prod.sku,
        imagen: prod.images?.[0]?.image?.url || '',
      };
    });

    console.log(`Enviando ${productosParaMeili.length} productos a la Inteligencia Artificial...`);

    // 5. Enviamos el bloque completo
    const index = meiliClient.index('catalogo_mayorista');
    const respuesta = await index.addDocuments(productosParaMeili);
    
    console.log('¡Migración encolada con éxito! Ticket:', respuesta);
    process.exit(0);
  } catch (error) {
    console.error('Error catastrófico:', error);
    process.exit(1);
  }
}

run();
