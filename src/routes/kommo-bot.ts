import { PayloadHandler } from 'payload/config';
import payload from 'payload';

export const kommoSearchHandler: PayloadHandler = async (req, res) => {
  try {
    const { query, customer_name } = req.body;

    if (!query) {
      return res.status(400).json({ reply: "Dime qué producto buscas." });
    }

    
    const result = await payload.find({
      collection: 'productos',
      where: {
        and: [
          {
            title: {
              contains: query,  
            },
          },
          {
            quantity: {
              greater_than: 2,  
            },
          },
        ],
      },
      limit: 20,
    });

    const products = result.docs;
    const total = result.totalDocs;

     
    if (total > 20) {
      const sugerencias = products.slice(0, 6).map(p => p.title).join(', ');
      return res.status(200).json({
        success: true,
        is_ambiguous: true,
        reply: `¡Hola ${customer_name}! Encontré ${total} opciones para "${query}". 🧐\n\n¿Buscas algo como: ${sugerencias}?\n\nPor favor, dime el nombre o marca exacta para darte el precio.`
      });
    }

    
    if (total > 0) {
      let lista = products.map(p => {
        const nombreStr = (p.title || "Producto").toString();
        const precioStr = p.price !== undefined && p.price !== null ? p.price : "Consultar";
        const stockStr = p.quantity !== undefined ? p.quantity : "Varios";
        
        return `🥤 *${nombreStr.toUpperCase()}*\n💰 Precio: *$${precioStr}*\n🔗 [Ver en la web](https://loanmayorista.site/productos/${p.slug || p.id})`;
   //    return `🥤 *${nombreStr.toUpperCase()}*\n💰 Precio: *$${precioStr}*\n🔗 `;
      }).join('\n\n');

      return res.status(200).json({
        success: true,
        is_ambiguous: false,
        reply: `¡Claro ${customer_name}! Esto es lo que tengo disponible:\n\n${lista} \n `
      });
    }

     
    return res.status(200).json({
      success: false,
      is_ambiguous: false,
      reply: `Lo siento ${customer_name}, no encontré "${query}" con stock suficiente. ¿Deseas consultar otro producto?`
    });

  } catch (error) {
    console.error("ERROR EN KOMMO BOT:", error);
    return res.status(500).json({ 
      reply: "Error interno en el servidor de catálogo.",
      debug: error.message 
    });
  }
};