async function probarBuscador() {
  try {
    // Importamos todo el módulo de forma dinámica
    const meiliModule = await import('meilisearch');
    
    // Extraemos la clase correcta, cubriendo todas las posibilidades de la librería
    // (Fíjate en la "s" minúscula de la primera opción)
    const MeilisearchClass = meiliModule.Meilisearch || meiliModule.MeiliSearch || meiliModule.default;

    if (!MeilisearchClass) {
      console.log("Contenido interno del módulo:", meiliModule);
      throw new Error("No pudimos encontrar la clase constructora en la librería.");
    }

    // 1. Nos conectamos al motor local instanciando la clase encontrada
    const client = new MeilisearchClass({
      host: 'http://127.0.0.1:7700',
      apiKey: 'Panda*Milei*2030*lg*black*7005868*cijl', // Reemplaza por tu clave
    });

    const index = client.index('catalogo_mayorista');

    // 2. Creamos dos productos de prueba
    const productosTest = [
      {
        id: 1, 
        nombre: 'Harina Pan Blanca Bulto 20 Unidades',
        etiquetas: 'harina, arepas, maiz, desayuno, viveres',
        precio: 25.00
      },
      {
        id: 2,
        nombre: 'Caja Especial Cena Romántica', 
        etiquetas: 'cena, pareja, romance, vino, queso, regalo',
        precio: 45.00
      }
    ];

    console.log('Enviando productos a Meilisearch...');
    
    // 3. Los insertamos en el índice
    const respuesta = await index.addDocuments(productosTest);
    console.log('¡Productos encolados exitosamente! Ticket de la tarea:', respuesta);

  } catch (error) {
    console.error('Hubo un error:', error);
  }
}

probarBuscador();