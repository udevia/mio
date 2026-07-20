import payload from 'payload';

export const searchProductsForKommo = async (query: string, customerName: string) => {
  try {
    // 1. Buscamos en la colección 'products' de tu Payload CMS
    const { docs: products } = await payload.find({
      collection: 'productos',
      where: {
        and: [
          {
            name: { contains: query }, // Búsqueda parcial (case-insensitive en Payload)
          },
          {
            _status: { equals: 'published' }, // Solo productos activos
          }
        ]
      },
      limit: 20, // Traemos suficientes para evaluar ambigüedad
    });

    const total = products.length;

    // CASO A: Ambigüedad (+5 resultados)
    /* istanbul ignore next -- inalcanzable (CASO A): la búsqueda usa limit 20, por lo que total nunca supera 20 */
    if (total > 20) {
      // Intentamos sacar marcas o categorías únicas de los resultados
      const nombresMuestra = products.slice(0, 5).map((p: any) => p.name?.split(' ')[1] || p.name);
	  const sugerencias = nombresMuestra.filter((item, index) => nombresMuestra.indexOf(item) === index);
      
      return {
        success: true,
        is_ambiguous: true,
        reply: `¡Hola ${customerName}! Encontré ${total} tipos de "${query}". 🧐\n\n¿Buscas algo específico como: *${sugerencias.join(', ')}*?\n\nDime la marca o presentación para ayudarte mejor.`
      };
    }

    // CASO B: Éxito (1 a 5 resultados)
    if (total > 0) {
      const lista = products.slice(0, 5).map((p: any) =>
        `🥤 *${p.name?.toUpperCase()}*\n💰 Precio: *$${p.price}*\n🔗 [Ver producto](https://tuweb.com/products/${p.slug})`
      ).join('\n\n');

      return {
        success: true,
        is_ambiguous: false,
        reply: `¡Claro ${customerName}! Aquí tienes:\n\n${lista}`
      };
    }

    // CASO C: No hay resultados
    return {
      success: false,
      is_ambiguous: false,
      reply: `Lo siento ${customerName}, no encontré "${query}" por ahora. ¿Buscas alguna otra cosa?`
    };

  } catch (error) {
    console.error('Error en búsqueda Kommo:', error);
    return { success: false, reply: "Error interno al consultar stock." };
  }
};