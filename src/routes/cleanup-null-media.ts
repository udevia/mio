import express, { Request, Response } from 'express';
import payload from 'payload';
import { PayloadRequest } from 'payload/types';

const router = express.Router();

/**
 * Endpoint para limpiar referencias null a archivos de media en productos
 * Esto ayuda a prevenir errores cuando se eliminan archivos de media
 */
router.post('/cleanup-null-media', async (req: Request, res: Response) => {
  try {
    // Verificar autenticación de admin
    const payloadReq = req as PayloadRequest;
    if (!payloadReq.user || payloadReq.user.collection !== 'admins') {
      return res.status(401).json({ 
        success: false, 
        message: 'No autorizado. Se requiere autenticación de administrador.' 
      });
    }

    console.log('[Cleanup Null Media] Iniciando limpieza de referencias null...');

    // Obtener todos los productos
    const allProducts = await payload.find({
      collection: 'productos',
      limit: 10000,
      depth: 1, // Necesitamos poblar las imágenes
    });

    console.log(`[Cleanup Null Media] Encontrados ${allProducts.docs.length} productos`);

    const results = {
      processed: 0,
      cleaned: 0,
      errors: [] as Array<{ productId: string; error: string }>,
    };

    // Procesar cada producto
    for (const product of allProducts.docs) {
      try {
        if (!product.images || !Array.isArray(product.images)) {
          continue;
        }

        const validImages: any[] = [];
        let hasNullImages = false;

        // Verificar cada imagen
        for (const imageItem of product.images) {
          if (!imageItem || !imageItem.image) {
            hasNullImages = true;
            continue;
          }

          // Si image es un objeto poblado, verificar que tenga id y filename
          if (typeof imageItem.image === 'object') {
            if (imageItem.image.id && imageItem.image.filename) {
              validImages.push({
                image: imageItem.image.id,
              });
            } else {
              hasNullImages = true;
            }
          } else if (typeof imageItem.image === 'string') {
            // Si es un ID, verificar que el archivo existe
            try {
              const mediaItem = await payload.findByID({
                collection: 'media',
                id: imageItem.image,
                depth: 0,
              });
              
              if (mediaItem && mediaItem.filename) {
                validImages.push({
                  image: imageItem.image,
                });
              } else {
                hasNullImages = true;
              }
            } catch (error) {
              // El archivo no existe, omitirlo
              hasNullImages = true;
            }
          } else {
            hasNullImages = true;
          }
        }

        // Si hay imágenes null, actualizar el producto
        if (hasNullImages) {
          // Si no quedan imágenes válidas, asignar imagen por defecto
          const imagesToSet = validImages.length > 0 
            ? validImages 
            : [{ image: '69302f9bc143c251c2b57b85' }]; // Imagen por defecto

          await payload.update({
            collection: 'productos',
            id: product.id,
            data: {
              images: imagesToSet,
            },
          });

          results.cleaned++;
          console.log(`[Cleanup Null Media] Producto ${product.title} (${product.id}) limpiado`);
        }

        results.processed++;
      } catch (error: any) {
        const errorMsg = error.message || 'Error desconocido';
        results.errors.push({ productId: product.id, error: errorMsg });
        console.error(`[Cleanup Null Media] Error procesando producto ${product.id}:`, error);
      }
    }

    console.log(`[Cleanup Null Media] Proceso completado:`);
    console.log(`  - Procesados: ${results.processed}`);
    console.log(`  - Limpiados: ${results.cleaned}`);
    console.log(`  - Errores: ${results.errors.length}`);

    return res.json({
      success: true,
      message: 'Limpieza de referencias null completada',
      result: results,
    });
  } catch (error: any) {
    console.error('[Cleanup Null Media] Error general:', error);
    return res.status(500).json({
      success: false,
      message: 'Error al procesar la limpieza',
      error: error.message,
    });
  }
});

export default router;

