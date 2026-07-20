import express, { Request, Response } from "express";
import payload from "payload";
import { logAudit } from '../hooks/audit';
import axios from "axios";

const router = express.Router();

// Configuración de la API de A2 (ajustar según tu instalación)
const A2_API_URL = process.env.A2_API_URL || "http://localhost:8085";
const A2_SYNC_ENABLED = process.env.A2_SYNC_ENABLED === "true" || false;
const A2_SYNC_INTERVAL = parseInt(process.env.A2_SYNC_INTERVAL || "300000"); // 5 minutos por defecto

interface A2Product {
  codigo: string;
  precio: number;
  existencia: number;
}

interface SyncResult {
  success: number;
  errors: number;
  updated: number;
  notFound: number;
  details: Array<{
    codigo: string;
    status: "updated" | "not_found" | "error";
    message?: string;
  }>;
}

const round4 = (num: number) => {
  if (typeof num !== 'number' || isNaN(num)) return 0;
  return Math.round(num * 10000) / 10000;
};

/**
 * Función para sincronizar productos desde A2 Softway
 * Solo actualiza precio e inventario (quantity)
 */
async function syncProductsFromA2(): Promise<SyncResult> {
  const result: SyncResult = {
    success: 0,
    errors: 0,
    updated: 0,
    notFound: 0,
    details: [],
  };

  if (!A2_SYNC_ENABLED) {
    console.log("[Sync A2] Sincronización deshabilitada");
    return result;
  }

  try {
    console.log(`[Sync A2] Iniciando sincronización desde ${A2_API_URL}/api/products/sync`);

    // Consultar API de A2
    const response = await axios.get<A2Product[]>(`${A2_API_URL}/api/products/sync`, {
      timeout: 30000, // 30 segundos de timeout
      headers: {
        "Content-Type": "application/json",
      },
    });

    const a2Products = response.data;

    if (!Array.isArray(a2Products) || a2Products.length === 0) {
      console.log("[Sync A2] No se recibieron productos desde A2");
      return result;
    }

    console.log(`[Sync A2] Recibidos ${a2Products.length} productos desde A2`);

    // Procesar cada producto
    for (const a2Product of a2Products) {
      try {
        // Validar datos requeridos
        if (!a2Product.codigo || a2Product.precio === undefined || a2Product.existencia === undefined) {
          result.errors++;
          result.details.push({
            codigo: a2Product.codigo || "N/A",
            status: "error",
            message: "Faltan campos requeridos (codigo, precio, existencia)",
          });
          continue;
        }

        // Buscar producto en MongoDB por código interno
        const existingProduct = await payload.find({
          collection: "productos",
          where: {
            code: {
              equals: a2Product.codigo,
            },
          },
          limit: 1,
        });

        if (existingProduct.docs.length === 0) {
          // Producto no existe en MongoDB - solo loguear, no crear
          result.notFound++;
          result.details.push({
            codigo: a2Product.codigo,
            status: "not_found",
            message: "Producto no existe en ecommerce (solo se actualizan productos existentes)",
          });
          continue;
        }

        // v17: INTEGRACIÓN CON KARDEX ALPHA
        // En lugar de actualizar el producto directamente, creamos un movimiento de ajuste
        // si hay diferencia de inventario para mantener la trazabilidad.
        const currentStock = Number(existingProduct.docs[0].quantity) || 0;
        const newStock = Number(a2Product.existencia) || 0;
        const delta = round4(newStock - currentStock);

        // ⚠️ CRÍTICO: Usamos el Model directamente con $set selectivo para el precio.
        // payload.update() haría un $set del documento completo, sobrescribiendo
        // el 'quantity' actualizado atómicamente por el Kardex (race condition).
        const productModel = (payload as any).collections['productos'].Model;
        const oldPrice = existingProduct.docs[0].price;
        await productModel.updateOne(
          { _id: existingProduct.docs[0].id },
          { $set: { price: a2Product.precio } }
        );
        // Auditoría: cambio de precio (mutación Mongo cruda, invisible a los hooks)
        if (oldPrice !== a2Product.precio) {
          logAudit({
            collectionSlug: 'productos',
            docId: String(existingProduct.docs[0].id),
            operation: 'update',
            changes: { price: { before: oldPrice ?? null, after: a2Product.precio ?? null } },
            sourceOverride: 'a2_sync',
          });
        }

        // Si hay cambio de stock, registrar en Kardex
        if (Math.abs(delta) > 0.0001) {
          await payload.create({
            collection: 'inventory-movements',
            data: {
              product: existingProduct.docs[0].id,
              type: delta > 0 ? 'in' : 'out',
              concept: 'manual_adjustment',
              quantity: Math.abs(delta),
              referenceDocument: 'Sincronización A2 Softway',
              notes: `Ajuste automático por sincronización externa (A2). Stock anterior ecommerce: ${currentStock}, Stock A2: ${newStock}`,
            } as any
          });
          console.log(`[Sync A2] Kardex: Registrado ajuste de ${delta} para producto ${a2Product.codigo}`);
        }

        result.updated++;
        result.success++;
        result.details.push({
          codigo: a2Product.codigo,
          status: "updated",
        });

        // Log cada 100 productos para no saturar
        if (result.updated % 100 === 0) {
          console.log(`[Sync A2] Progreso: ${result.updated} productos actualizados...`);
        }
      } catch (error: any) {
        result.errors++;
        result.details.push({
          codigo: a2Product.codigo || "N/A",
          status: "error",
          message: error.message || "Error desconocido",
        });
        console.error(`[Sync A2] Error al actualizar producto ${a2Product.codigo}:`, error.message);
      }
    }

    console.log(
      `[Sync A2] Sincronización completada: ${result.updated} actualizados, ${result.notFound} no encontrados, ${result.errors} errores`
    );
  } catch (error: any) {
    console.error("[Sync A2] Error al sincronizar productos:", error.message);
    if (error.code === "ECONNREFUSED") {
      console.error(`[Sync A2] No se pudo conectar a ${A2_API_URL}. ¿Está corriendo el servicio A2?`);
    }
    result.errors++;
  }

  return result;
}

/**
 * Endpoint manual para sincronización
 * GET /api/sync/a2/products
 */
router.get("/a2/products", async (req: Request, res: Response) => {
  try {
    console.log("[Sync A2] Sincronización manual iniciada");
    const result = await syncProductsFromA2();

    res.json({
      message: "Sincronización completada",
      timestamp: new Date().toISOString(),
      result,
    });
  } catch (error: any) {
    console.error("[Sync A2] Error en sincronización manual:", error);
    res.status(500).json({
      error: "Error al sincronizar productos",
      message: error.message,
    });
  }
});

// Variable para almacenar el intervalo
let syncInterval: NodeJS.Timeout | null = null;

/**
 * Iniciar sincronización automática
 */
export function startAutoSync(): void {
  if (!A2_SYNC_ENABLED) {
    console.log("[Sync A2] Sincronización automática deshabilitada");
    return;
  }

  if (syncInterval) {
    console.log("[Sync A2] Sincronización automática ya está corriendo");
    return;
  }

  console.log(`[Sync A2] Iniciando sincronización automática cada ${A2_SYNC_INTERVAL / 1000} segundos`);

  // Ejecutar inmediatamente al iniciar
  syncProductsFromA2().catch((error) => {
    console.error("[Sync A2] Error en sincronización inicial:", error);
  });

  // Programar sincronización periódica
  syncInterval = setInterval(() => {
    syncProductsFromA2().catch((error) => {
      console.error("[Sync A2] Error en sincronización automática:", error);
    });
  }, A2_SYNC_INTERVAL);
}

/**
 * Detener sincronización automática
 */
export function stopAutoSync(): void {
  if (syncInterval) {
    clearInterval(syncInterval);
    syncInterval = null;
    console.log("[Sync A2] Sincronización automática detenida");
  }
}

export default router;


