async function probarBusqueda() {
  try {
    const meiliModule = await import('meilisearch');
    const MeilisearchClass = meiliModule.Meilisearch || meiliModule.MeiliSearch || meiliModule.default;

    // 1. Conexión local
    const client = new MeilisearchClass({
      host: 'http://127.0.0.1:7700',
      apiKey: 'Panda*Milei*2030*lg*black*7005868*cijl', // Reemplaza por tu clave maestra
    });

    const index = client.index('catalogo_mayorista');

    console.log('Preguntándole a la IA por: "algo para enamorados"... \n');

    // 2. Ejecutamos la búsqueda híbrida/vectorial obligando a usar el embedder de Ollama
    const resultados = await index.search('algo para enamorados', {
      hybrid: {
        semanticRatio: 1.0, // 1.0 significa que confíe 100% en el criterio de la IA
        embedder: 'ia_ollama'
      }
    });

    // 3. Mostramos el resultado en consola
    console.log('--- RESULTADOS DE LA IA ---');
    if (resultados.hits.length === 0) {
      console.log('No se encontraron resultados.');
    } else {
      resultados.hits.forEach((producto, index) => {
        console.log(`${index + 1}. ${producto.nombre} - Precio: $${producto.precio}`);
      });
    }

  } catch (error) {
    console.error('Hubo un error al buscar:', error);
  }
}

// ¡Esta es la línea corregida!
probarBusqueda();