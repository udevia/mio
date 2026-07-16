import express, { Request, Response } from 'express';
import payload from 'payload';
import { PayloadRequest } from 'payload/types';

const router = express.Router();

/**
 * Endpoint para asociar imágenes masivamente a productos por código interno
 * Busca imágenes cuyo nombre de archivo (sin extensión) coincida con el código interno del producto
 * Formatos soportados: jpg, jpeg, png, webp
 */
router.post('/associate-images', async (req: Request, res: Response) => {
  try {
    // Verificar autenticación de admin
    const payloadReq = req as PayloadRequest;
    if (!payloadReq.user || payloadReq.user.collection !== 'admins') {
      return res.status(401).json({ 
        success: false, 
        message: 'No autorizado. Se requiere autenticación de administrador.' 
      });
    }

    console.log('[Associate Images] Iniciando asociación masiva de imágenes...');

    // Obtener todas las imágenes de Media
    const allMedia = await payload.find({
      collection: 'media',
      limit: 10000, // Obtener todas las imágenes
      depth: 0,
    });

    console.log(`[Associate Images] Encontradas ${allMedia.docs.length} imágenes en Media`);

    const results = {
      processed: 0,
      associated: 0,
      skipped: 0,
      errors: [] as Array<{ filename: string; error: string }>,
      details: [] as Array<{ filename: string; productCode: string; productTitle: string; status: string }>,
    };

    // Extensiones de imagen soportadas
    const imageExtensions = ['.jpg', '.jpeg', '.png', '.webp'];

    // Procesar cada imagen
    for (const mediaItem of allMedia.docs) {
      try {
        // Validar que el mediaItem existe y tiene filename
        if (!mediaItem || !mediaItem.filename) {
          results.skipped++;
          continue;
        }

        const filename = mediaItem.filename;
        
        // Verificar si es una imagen con extensión soportada
        const hasValidExtension = imageExtensions.some(ext => 
          filename.toLowerCase().endsWith(ext.toLowerCase())
        );

        if (!hasValidExtension) {
          results.skipped++;
          continue;
        }

        // Extraer el código del nombre del archivo (sin extensión)
        const codeFromFilename = filename
          .replace(/\.(jpg|jpeg|png|webp)$/i, '')
          .trim();

        if (!codeFromFilename) {
          results.skipped++;
          continue;
        }

        // Buscar producto con ese código interno
        const products = await payload.find({
          collection: 'productos',
          where: {
            code: {
              equals: codeFromFilename,
            },
          },
          limit: 1,
          depth: 0,
        });

        if (products.docs.length === 0) {
          results.skipped++;
          results.details.push({
            filename,
            productCode: codeFromFilename,
            productTitle: 'No encontrado',
            status: 'skipped',
          });
          continue;
        }

        const product = products.docs[0];
        results.processed++;

        // ID de la imagen por defecto (debe coincidir con el de Products.ts)
        const DEFAULT_IMAGE_ID = "69302f9bc143c251c2b57b85";

        // Verificar si la imagen ya está asociada al producto
        const existingImages = product.images || [];
        const imageAlreadyAssociated = existingImages.some((img: any) => {
          const imageId = typeof img.image === 'object' ? img.image.id : img.image;
          return imageId === mediaItem.id;
        });

        if (imageAlreadyAssociated) {
          results.skipped++;
          results.details.push({
            filename,
            productCode: codeFromFilename,
            productTitle: product.title,
            status: 'already_associated',
          });
          continue;
        }

        // Filtrar imágenes existentes:
        // 1. Eliminar la imagen por defecto si existe
        // 2. Eliminar la nueva imagen si ya está (aunque ya verificamos arriba, por seguridad)
        const filteredImages = existingImages.filter((img: any) => {
          const imageId = typeof img.image === 'object' ? img.image.id : img.image;
          // Eliminar imagen por defecto y la nueva imagen (si está duplicada)
          return imageId !== DEFAULT_IMAGE_ID && imageId !== mediaItem.id;
        });

        // Colocar la nueva imagen al inicio del array (imagen principal)
        const updatedImages = [
          {
            image: mediaItem.id,
          },
          ...filteredImages, // Las demás imágenes van después
        ];

        await payload.update({
          collection: 'productos',
          id: product.id,
          data: {
            images: updatedImages,
          },
        });

        results.associated++;
        results.details.push({
          filename,
          productCode: codeFromFilename,
          productTitle: product.title,
          status: 'associated',
        });

        console.log(`[Associate Images] Imagen ${filename} asociada a producto ${product.title} (${codeFromFilename})`);
      } catch (error: any) {
        const filename = (mediaItem && (mediaItem as any).filename) ? (mediaItem as any).filename : 'desconocido';
        const errorMsg = error.message || 'Error desconocido';
        results.errors.push({ filename, error: errorMsg });
        console.error(`[Associate Images] Error procesando imagen ${filename}:`, error);
      }
    }

    console.log(`[Associate Images] Proceso completado:`);
    console.log(`  - Procesadas: ${results.processed}`);
    console.log(`  - Asociadas: ${results.associated}`);
    console.log(`  - Omitidas: ${results.skipped}`);
    console.log(`  - Errores: ${results.errors.length}`);

    return res.json({
      success: true,
      message: 'Proceso de asociación completado',
      result: results,
    });
  } catch (error: any) {
    console.error('[Associate Images] Error general:', error);
    return res.status(500).json({
      success: false,
      message: 'Error al procesar la asociación de imágenes',
      error: error.message,
    });
  }
});

/**
 * Endpoint GET para obtener estadísticas de imágenes sin asociar
 */
router.get('/images-stats', async (req: Request, res: Response) => {
  try {
    // Verificar autenticación de admin
    const payloadReq = req as PayloadRequest;
    if (!payloadReq.user || payloadReq.user.collection !== 'admins') {
      return res.status(401).json({ 
        success: false, 
        message: 'No autorizado. Se requiere autenticación de administrador.' 
      });
    }

    // Obtener todas las imágenes
    const allMedia = await payload.find({
      collection: 'media',
      limit: 10000,
      depth: 0,
    });

    // Obtener todos los productos
    const allProducts = await payload.find({
      collection: 'productos',
      limit: 10000,
      depth: 1, // Necesitamos las imágenes pobladas
    });

    const imageExtensions = ['.jpg', '.jpeg', '.png', '.webp'];
    const unassociatedImages: Array<{ filename: string; code: string }> = [];
    const associatedCount = 0;

    // Crear un mapa de códigos de productos para búsqueda rápida
    const productCodesMap = new Map<string, any>();
    allProducts.docs.forEach((product: any) => {
      if (product.code) {
        productCodesMap.set(product.code, product);
      }
    });

    // Verificar cada imagen
    for (const mediaItem of allMedia.docs) {
      // Validar que el mediaItem existe y tiene filename
      if (!mediaItem || !mediaItem.filename) {
        continue;
      }

      const filename = mediaItem.filename;
      const hasValidExtension = imageExtensions.some(ext => 
        filename.toLowerCase().endsWith(ext.toLowerCase())
      );

      if (!hasValidExtension) continue;

      const codeFromFilename = filename
        .replace(/\.(jpg|jpeg|png|webp)$/i, '')
        .trim();

      if (!codeFromFilename) continue;

      const product = productCodesMap.get(codeFromFilename);
      if (!product) {
        unassociatedImages.push({ filename, code: codeFromFilename });
        continue;
      }

      // Verificar si está asociada
      const existingImages = product.images || [];
      const isAssociated = existingImages.some((img: any) => {
        const imageId = typeof img.image === 'object' ? img.image.id : img.image;
        return imageId === mediaItem.id;
      });

      if (!isAssociated) {
        unassociatedImages.push({ filename, code: codeFromFilename });
      }
    }

    return res.json({
      success: true,
      stats: {
        totalImages: allMedia.docs.length,
        totalProducts: allProducts.docs.length,
        unassociatedImages: unassociatedImages.length,
        unassociatedList: unassociatedImages.slice(0, 100), // Primeras 100
      },
    });
  } catch (error: any) {
    console.error('[Associate Images] Error obteniendo estadísticas:', error);
    return res.status(500).json({
      success: false,
      message: 'Error al obtener estadísticas',
      error: error.message,
    });
  }
});

export default router;

