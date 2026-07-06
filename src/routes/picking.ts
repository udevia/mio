import { Router } from 'express';
import payload from 'payload';
import { getStatusIdByName, STATUS_NAME } from '../constants/order-status';

const pickingRouter = Router();

pickingRouter.get('/lista', async (req: any, res) => {
  console.log('>>> [PICKING API] PUERTA ABIERTA - INICIANDO BUSQUEDA <<<');
  try {
    // 1. Usar el ID comprobado en purchase-suggestion
    const FACTURADO_ID = await getStatusIdByName(STATUS_NAME.FACTURADO);
    if (!FACTURADO_ID) {
      return res.status(500).json({ error: 'No existe el estado "Facturado" en el sistema.' });
    }

    // 2. Buscar Órdenes (Usaremos 'payload' directo como en purchase-suggestion)
    // Buscamos sin filtro de usuario primero para asegurar que los datos existen
    const ordersRes = await payload.find({
      collection: 'ordenes',
      where: {
        status: { equals: FACTURADO_ID }
      },
      sort: '-createdAt',
      limit: 50,
      depth: 2, 
    });

    console.log(`>>> [PICKING API] RESULTADO: ${ordersRes.totalDocs} facturas encontradas. <<<`);

    const formattedWithDetails = await Promise.all(ordersRes.docs.map(async (ord: any) => {
      const productList = await Promise.all((ord.products || []).map(async (p: any) => {
          const prodInfo = Array.isArray(p.product) ? p.product[0] : p.product;
          
          // FILTRO: Solo productos marcados como 'detal'
          if (!prodInfo || prodInfo.detal !== true) {
            return null;
          }

          // Asegurar URL absoluta para la App Android
          let img = '/assets/placeholder.png';
          if (prodInfo?.images && prodInfo.images.length > 0) {
            const firstImg = prodInfo.images[0].image;
            if (firstImg && typeof firstImg === 'object' && firstImg.url) {
              img = firstImg.url;
            } else if (typeof firstImg === 'string') {
              try {
                const mediaDoc = await payload.findByID({ collection: 'media', id: firstImg, depth: 0 });
                if (mediaDoc && mediaDoc.url) {
                  img = mediaDoc.url;
                }
              } catch (e) {
                console.error('>>> [PICKING API] Error resolviendo imagen:', firstImg);
              }
            }
          }
          
          if (img && !img.startsWith('http')) {
             img = `${payload.config.serverURL || 'https://admin.loanmayorista.site'}${img}`;
          }

          return {
            id: prodInfo?.id,
            title: prodInfo?.title || 'Producto',
            sku: prodInfo?.sku || 'N/A',
            code: prodInfo?.code || '',
            quantity: Number(p.quantity) || 0,
            image: img,
            detal: prodInfo.detal
          };
      }));

      // Filtrar los null (productos no-detal)
      const filteredProducts = productList.filter(p => p !== null);

      return {
        id: ord.id,
        number: ord.number || 'S/N',
        clientName: ord.invoice?.name || 'Consumidor Final',
        products: filteredProducts
      };
    }));

    // FILTRO FINAL: Solo órdenes que tengan al menos un producto detal
    const formatted = formattedWithDetails.filter(o => o.products.length > 0);

    res.json({ success: true, orders: formatted });
  } catch (error: any) {
    console.error('>>> [PICKING API] ERROR:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/sistema-picking/mark-packed
pickingRouter.post('/mark-packed', async (req: any, res) => {
    const { orderId } = req.body;
    if (!orderId) return res.status(400).json({ error: 'orderId es requerido' });

    console.log(`>>> [PICKING API] MARCANDO ORDEN ${orderId} COMO EMBALADA... <<<`);

    try {
        // 1. Usar el ID exacto del estado "Embalado" proporcionado
        const nextStatusId = await getStatusIdByName(STATUS_NAME.EMBALADO);

        // 2. Actualizar la Orden (removido pickingDate porque no está en el esquema de la BD)
        const updatedOrder = await payload.update({
            collection: 'ordenes',
            id: orderId,
            data: {
                status: nextStatusId
            }
        });

        console.log(`>>> [PICKING API] EXITO: Orden ${updatedOrder.number} actualizada a estado ${nextStatusId} <<<`);
        res.json({ success: true, order: updatedOrder });
    } catch (error: any) {
        console.error('>>> [PICKING API] ERROR AL MARCAR:', error.message);
        res.status(500).json({ error: error.message });
    }
});

export default pickingRouter;
