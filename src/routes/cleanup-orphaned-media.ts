import express, { Request, Response } from 'express';
import payload from 'payload';
import { PayloadRequest } from 'payload/types';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';

const router = express.Router();

// Middleware para verificar autenticación de administrador
// Soporta tanto sesión (req.user) como API Key
const authenticateAdmin = async (req: Request, res: Response, next: Function) => {
  const payloadReq = req as PayloadRequest;
  
  // Verificar si hay usuario en sesión
  if (payloadReq.user && payloadReq.user.collection === 'admins') {
    return next();
  }
  
  // Si no hay sesión, verificar API Key
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('users API-Key ')) {
    const apiKey = authHeader.replace('users API-Key ', '').trim();
    
    try {
      // Buscar admin por API Key
      const adminUser = await payload.find({
        collection: 'admins',
        where: {
          apiKey: {
            equals: apiKey,
          },
        },
        limit: 1,
      });
      
      if (adminUser.docs.length > 0) {
        // Adjuntar usuario a la request
        (req as PayloadRequest).user = adminUser.docs[0];
        return next();
      }
    } catch (error) {
      console.error('[Cleanup Orphaned Media] Error verificando API Key:', error);
    }
  }
  
  // Si no hay autenticación válida, devolver error
  return res.status(401).json({ 
    success: false, 
    message: 'No autorizado. Se requiere autenticación de administrador (sesión o API Key).' 
  });
};

/**
 * Endpoint para diagnosticar qué archivos de media no existen físicamente
 */
router.post('/diagnose-orphaned-media', authenticateAdmin, async (req: Request, res: Response) => {
  try {
    // Directorio donde Payload almacena los archivos
    // En producción, puede estar en dist/media o en la raíz del proyecto
    const possiblePaths = [
      path.resolve(process.cwd(), 'dist', 'media'), // Producción compilada
      path.resolve(process.cwd(), 'media'), // Desarrollo o producción sin dist
      path.resolve(__dirname, '..', '..', 'media'), // Relativo al archivo compilado
      path.resolve(__dirname, '..', 'media'), // Relativo al src
    ];
    
    let mediaDir: string | null = null;
    for (const possiblePath of possiblePaths) {
      if (fs.existsSync(possiblePath)) {
        mediaDir = possiblePath;
        break;
      }
    }
    
    if (!mediaDir) {
      return res.status(400).json({
        success: false,
        message: `No se encontró el directorio de media. Rutas probadas: ${possiblePaths.join(', ')}`,
        possiblePaths: possiblePaths,
      });
    }

    console.log(`[Cleanup Orphaned Media] Directorio de media encontrado: ${mediaDir}`);
    console.log(`[Cleanup Orphaned Media] Escaneando directorio: ${mediaDir}`);

    // Obtener todos los registros de media
    const allMedia = await payload.find({
      collection: 'media',
      limit: 10000,
      depth: 0,
    });

    console.log(`[Cleanup Orphaned Media] Encontrados ${allMedia.docs.length} registros en la base de datos`);

    const results = {
      totalRecords: allMedia.docs.length,
      existingFiles: 0,
      orphanedRecords: [] as Array<{ id: string; filename: string; usedInProducts: number }>,
      errors: [] as Array<{ id: string; filename: string; error: string }>,
    };

    // Verificar cada registro
    for (const mediaRecord of allMedia.docs) {
      try {
        if (!mediaRecord.filename) {
          results.orphanedRecords.push({
            id: mediaRecord.id,
            filename: 'Sin nombre de archivo',
            usedInProducts: 0,
          });
          continue;
        }

        // Verificar si el archivo existe físicamente
        const filePath = path.join(mediaDir, mediaRecord.filename);
        const fileExists = fs.existsSync(filePath);

        if (!fileExists) {
          // Verificar si algún producto está usando esta imagen
          // El campo images es un array de objetos con estructura { image: 'id' }
          const allProducts = await payload.find({
            collection: 'productos',
            limit: 10000,
            depth: 0,
          });

          let usedInProducts = 0;
          for (const product of allProducts.docs) {
            if (product.images && Array.isArray(product.images)) {
              for (const imageItem of product.images) {
                if (imageItem && imageItem.image) {
                  const imageId = typeof imageItem.image === 'string' 
                    ? imageItem.image 
                    : (imageItem.image.id || imageItem.image);
                  if (imageId === mediaRecord.id) {
                    usedInProducts++;
                    break; // Solo contar una vez por producto
                  }
                }
              }
            }
          }

          results.orphanedRecords.push({
            id: mediaRecord.id,
            filename: mediaRecord.filename,
            usedInProducts: usedInProducts,
          });
        } else {
          results.existingFiles++;
        }
      } catch (error: any) {
        const errorMsg = error.message || 'Error desconocido';
        results.errors.push({
          id: mediaRecord.id,
          filename: mediaRecord.filename || 'N/A',
          error: errorMsg,
        });
        console.error(`[Cleanup Orphaned Media] Error procesando registro ${mediaRecord.id}:`, error);
      }
    }

    console.log(`[Cleanup Orphaned Media] Diagnóstico completado:`);
    console.log(`  - Archivos existentes: ${results.existingFiles}`);
    console.log(`  - Registros huérfanos: ${results.orphanedRecords.length}`);

    return res.json({
      success: true,
      message: 'Diagnóstico completado',
      result: results,
    });
  } catch (error: any) {
    console.error('[Cleanup Orphaned Media] Error general:', error);
    return res.status(500).json({
      success: false,
      message: 'Error al procesar el diagnóstico',
      error: error.message,
    });
  }
});

/**
 * Endpoint para limpiar registros huérfanos de media
 * Solo elimina registros que:
 * 1. No tienen archivo físico
 * 2. NO están siendo usados por ningún producto
 */
router.post('/cleanup-orphaned-media', authenticateAdmin, async (req: Request, res: Response) => {
  try {
    const { dryRun = true, deleteUsed = false } = req.body;
    
    // Directorio donde Payload almacena los archivos
    // En producción, puede estar en dist/media o en la raíz del proyecto
    const possiblePaths = [
      path.resolve(process.cwd(), 'dist', 'media'), // Producción compilada
      path.resolve(process.cwd(), 'media'), // Desarrollo o producción sin dist
      path.resolve(__dirname, '..', '..', 'media'), // Relativo al archivo compilado
      path.resolve(__dirname, '..', 'media'), // Relativo al src
    ];
    
    let mediaDir: string | null = null;
    for (const possiblePath of possiblePaths) {
      if (fs.existsSync(possiblePath)) {
        mediaDir = possiblePath;
        break;
      }
    }
    
    if (!mediaDir) {
      return res.status(400).json({
        success: false,
        message: `No se encontró el directorio de media. Rutas probadas: ${possiblePaths.join(', ')}`,
        possiblePaths: possiblePaths,
      });
    }

    console.log(`[Cleanup Orphaned Media] Directorio de media encontrado: ${mediaDir}`);
    console.log(`[Cleanup Orphaned Media] Iniciando limpieza (dryRun: ${dryRun}, deleteUsed: ${deleteUsed})`);

    // Obtener todos los registros de media
    const allMedia = await payload.find({
      collection: 'media',
      limit: 10000,
      depth: 0,
    });

    const results = {
      scanned: 0,
      deleted: 0,
      skipped: 0,
      errors: [] as Array<{ id: string; filename: string; error: string }>,
      details: [] as Array<{ id: string; filename: string; action: string; reason: string }>,
    };

    // Obtener el modelo de Mongoose una vez al inicio
    // En Payload, las colecciones usan el slug como nombre del modelo
    let MediaModel: any = null;
    try {
      MediaModel = mongoose.connection.models.media || mongoose.model('media');
    } catch (modelError) {
      // Si el modelo no existe, intentar obtenerlo de otra forma
      console.warn('[Cleanup Orphaned Media] No se pudo obtener el modelo de Mongoose, se usará payload.delete con manejo de errores');
    }

    // Procesar cada registro
    for (const mediaRecord of allMedia.docs) {
      results.scanned++;
      
      try {
        // Verificar si el registro tiene filename null o undefined
        // Estos registros causan crashes en los hooks de Payload
        const hasNullFilename = !mediaRecord.filename || mediaRecord.filename === null || mediaRecord.filename === undefined;
        
        if (hasNullFilename) {
          // Registro sin nombre de archivo - usar eliminación directa desde el inicio
          // para evitar los hooks de Payload que fallan con filename null
          
          // Buscar productos que usen esta imagen
          const allProducts = await payload.find({
            collection: 'productos',
            limit: 10000,
            depth: 0,
          });

          let usedInProducts = 0;
          for (const product of allProducts.docs) {
            if (product.images && Array.isArray(product.images)) {
              for (const imageItem of product.images) {
                if (imageItem && imageItem.image) {
                  const imageId = typeof imageItem.image === 'string' 
                    ? imageItem.image 
                    : (imageItem.image.id || imageItem.image);
                  if (imageId === mediaRecord.id) {
                    usedInProducts++;
                    break;
                  }
                }
              }
            }
          }

          if (usedInProducts > 0 && !deleteUsed) {
            results.skipped++;
            results.details.push({
              id: mediaRecord.id,
              filename: 'Sin nombre de archivo',
              action: 'skipped',
              reason: `En uso por ${usedInProducts} producto(s)`,
            });
            continue;
          }

          if (!dryRun) {
            // Para registros sin filename, usar SOLO eliminación directa de MongoDB
            // NO intentar payload.delete porque falla en los hooks
            if (MediaModel) {
              try {
                await MediaModel.findByIdAndDelete(mediaRecord.id);
                results.deleted++;
                results.details.push({
                  id: mediaRecord.id,
                  filename: 'Sin nombre de archivo',
                  action: 'deleted',
                  reason: 'Sin nombre de archivo (eliminado directamente de DB)',
                });
                console.log(`[Cleanup Orphaned Media] Registro sin filename eliminado directamente: ${mediaRecord.id}`);
              } catch (deleteError: any) {
                results.errors.push({
                  id: mediaRecord.id,
                  filename: 'Sin nombre de archivo',
                  error: deleteError.message || 'Error al eliminar registro sin filename',
                });
                results.skipped++;
                results.details.push({
                  id: mediaRecord.id,
                  filename: 'Sin nombre de archivo',
                  action: 'skipped',
                  reason: `Error al eliminar: ${deleteError.message || 'Error desconocido'}`,
                });
                console.error(`[Cleanup Orphaned Media] Error eliminando registro sin filename ${mediaRecord.id}:`, deleteError);
              }
            } else {
              // Si no hay modelo de Mongoose, marcar como error
              results.errors.push({
                id: mediaRecord.id,
                filename: 'Sin nombre de archivo',
                error: 'No se pudo obtener el modelo de Mongoose para eliminación directa',
              });
              results.skipped++;
              results.details.push({
                id: mediaRecord.id,
                filename: 'Sin nombre de archivo',
                action: 'skipped',
                reason: 'No se pudo obtener el modelo de Mongoose',
              });
            }
          } else {
            // Dry run - solo registrar que se eliminaría
            results.deleted++;
            results.details.push({
              id: mediaRecord.id,
              filename: 'Sin nombre de archivo',
              action: 'would_delete',
              reason: 'Sin nombre de archivo',
            });
          }
          continue;
        }

        // Verificar si el archivo existe físicamente
        const filePath = path.join(mediaDir, mediaRecord.filename);
        const fileExists = fs.existsSync(filePath);

        if (!fileExists) {
          // Verificar si algún producto está usando esta imagen
          const allProducts = await payload.find({
            collection: 'productos',
            limit: 10000,
            depth: 0,
          });

          let usedInProducts = 0;
          for (const product of allProducts.docs) {
            if (product.images && Array.isArray(product.images)) {
              for (const imageItem of product.images) {
                if (imageItem && imageItem.image) {
                  const imageId = typeof imageItem.image === 'string' 
                    ? imageItem.image 
                    : (imageItem.image.id || imageItem.image);
                  if (imageId === mediaRecord.id) {
                    usedInProducts++;
                    break;
                  }
                }
              }
            }
          }

          if (usedInProducts > 0 && !deleteUsed) {
            results.skipped++;
            results.details.push({
              id: mediaRecord.id,
              filename: mediaRecord.filename,
              action: 'skipped',
              reason: `Archivo no existe pero está en uso por ${usedInProducts} producto(s)`,
            });
            continue;
          }

          // El archivo no existe y no está en uso (o se permite eliminar aunque esté en uso)
          // Usar SOLO eliminación directa de MongoDB para evitar crashes en hooks de Payload
          // Los hooks de Payload fallan con registros corruptos (filename null, etc.)
          if (!dryRun) {
            if (MediaModel) {
              try {
                // Usar eliminación directa desde MongoDB para evitar hooks problemáticos
                await MediaModel.findByIdAndDelete(mediaRecord.id);
                
                results.deleted++;
                results.details.push({
                  id: mediaRecord.id,
                  filename: mediaRecord.filename || 'N/A',
                  action: 'deleted',
                  reason: usedInProducts > 0 
                    ? `Archivo no existe y está en uso por ${usedInProducts} producto(s) (eliminado por deleteUsed=true)`
                    : 'Archivo no existe y no está en uso',
                });
                console.log(`[Cleanup Orphaned Media] Registro eliminado directamente: ${mediaRecord.id}`);
              } catch (directDeleteError: any) {
                // Si falla la eliminación directa, registrar el error
                results.errors.push({
                  id: mediaRecord.id,
                  filename: mediaRecord.filename || 'N/A',
                  error: directDeleteError.message || 'Error al eliminar registro',
                });
                results.skipped++;
                results.details.push({
                  id: mediaRecord.id,
                  filename: mediaRecord.filename || 'N/A',
                  action: 'skipped',
                  reason: `Error al eliminar: ${directDeleteError.message || 'Error desconocido'}`,
                });
                console.error(`[Cleanup Orphaned Media] Error eliminando registro ${mediaRecord.id} (${mediaRecord.filename}):`, directDeleteError);
              }
            } else {
              // Si no hay modelo de Mongoose, registrar error
              results.errors.push({
                id: mediaRecord.id,
                filename: mediaRecord.filename || 'N/A',
                error: 'No se pudo obtener el modelo de Mongoose para eliminación directa',
              });
              results.skipped++;
              results.details.push({
                id: mediaRecord.id,
                filename: mediaRecord.filename || 'N/A',
                action: 'skipped',
                reason: 'No se pudo obtener el modelo de Mongoose',
              });
            }
          } else {
            // Dry run - solo registrar que se eliminaría
            results.deleted++;
            results.details.push({
              id: mediaRecord.id,
              filename: mediaRecord.filename,
              action: 'would_delete',
              reason: usedInProducts > 0 
                ? `Archivo no existe y está en uso por ${usedInProducts} producto(s) (eliminado por deleteUsed=true)`
                : 'Archivo no existe y no está en uso',
            });
          }
        } else {
          // El archivo existe, no hacer nada
          results.skipped++;
          results.details.push({
            id: mediaRecord.id,
            filename: mediaRecord.filename,
            action: 'skipped',
            reason: 'Archivo existe físicamente',
          });
        }
      } catch (error: any) {
        const errorMsg = error.message || 'Error desconocido';
        results.errors.push({
          id: mediaRecord.id,
          filename: mediaRecord.filename || 'N/A',
          error: errorMsg,
        });
        console.error(`[Cleanup Orphaned Media] Error procesando registro ${mediaRecord.id}:`, error);
      }
    }

    console.log(`[Cleanup Orphaned Media] Limpieza completada:`);
    console.log(`  - Escaneados: ${results.scanned}`);
    console.log(`  - Eliminados: ${results.deleted}`);
    console.log(`  - Omitidos: ${results.skipped}`);
    console.log(`  - Errores: ${results.errors.length}`);

    return res.json({
      success: true,
      message: dryRun 
        ? 'Análisis completado (modo dry-run, ningún registro fue eliminado)'
        : 'Limpieza completada',
      dryRun: dryRun,
      result: results,
    });
  } catch (error: any) {
    console.error('[Cleanup Orphaned Media] Error general:', error);
    return res.status(500).json({
      success: false,
      message: 'Error al procesar la limpieza',
      error: error.message,
    });
  }
});

export default router;

