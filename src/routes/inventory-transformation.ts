import express from 'express';
import payload from 'payload';

const router = express.Router();

// GET /api/inventory-transformation/suggestions
// Calcula sugerencias de transformación basadas en la demanda de los últimos 7 días
router.get('/suggestions', async (req: any, res) => {
  try {
    const user = req.user;
    if (!user || (user.collection !== 'admins' && user.collection !== 'supervisores')) {
      return res.status(403).json({ error: 'Acceso denegado.' });
    }

    // 1. Obtener todos los productos que son "Unidades" (tienen un bultoVariant asociado)
    const unitProductsRes = await payload.find({
      collection: 'productos',
      where: {
        and: [
          { bultoVariant: { exists: true } },
          { unitsPerBulto: { greater_than: 0 } }
        ]
      },
      limit: 500,
      depth: 1 // Para traer la info del bulto de una vez
    });

    const unitProducts = unitProductsRes.docs;
    
    // 2. Configuración de Línea de Tiempo Unificada (60 días)
    const daysToAnalyze = 60;
    const ERP_START_DATE = new Date('2026-03-23');
    const NOW = new Date();
    
    // Calcular cuántos días de data real tenemos en el ERP
    const erpDiffTime = Math.abs(NOW.getTime() - ERP_START_DATE.getTime());
    const erpAvailableDays = Math.floor(erpDiffTime / (1000 * 60 * 60 * 24));
    
    const modernDaysToQuery = Math.min(daysToAnalyze, erpAvailableDays);
    const historicalDaysNeeded = Math.max(0, daysToAnalyze - modernDaysToQuery);

    const dateThreshold = new Date();
    dateThreshold.setDate(dateThreshold.getDate() - modernDaysToQuery);

    // 2.1 Cargar Data Diaria Histórica (SQL 2025-2026)
    let historicalDaily: Record<string, Array<{d: string, v: number}>> = {};
    try {
      const fs = require('fs');
      const path = require('path');
      const histPath = path.join(__dirname, 'historical_daily_sales.json');
      const histPathParent = path.join(__dirname, '..', 'historical_daily_sales.json');
      
      let finalPath = '';
      if (fs.existsSync(histPath)) finalPath = histPath;
      else if (fs.existsSync(histPathParent)) finalPath = histPathParent;

      if (finalPath) {
        historicalDaily = JSON.parse(fs.readFileSync(finalPath, 'utf8'));
      }
    } catch (e) {
      console.warn('[Transformation] Error cargando históricos:', e);
    }

    const suggestions = [];

    for (const prod of unitProducts) {
      // 3. Obtener ventas recientes (MERN)
      const salesRes = await payload.find({
        collection: 'inventory-movements',
        where: {
          and: [
            { product: { equals: prod.id } },
            { concept: { equals: 'order' } },
            { createdAt: { greater_than_equal: dateThreshold.toISOString() } }
          ]
        },
        limit: 1000,
        depth: 0
      });

      const round4 = (num: number) => Math.round(num * 10000) / 10000;
      const salesRecent = salesRes.docs.reduce((sum, mov: any) => sum + Math.abs(mov.quantity), 0);

      // 4. Obtener ventas históricas (Legacy SQL)
      let salesHistorical = 0;
      const skuHistory = historicalDaily[prod.code] || [];
      if (historicalDaysNeeded > 0 && skuHistory.length > 0) {
        // Tomamos los últimos registros que sumen el periodo faltante
        const lastDaysOfHistory = skuHistory.slice(-historicalDaysNeeded);
        salesHistorical = lastDaysOfHistory.reduce((acc, curr) => acc + (curr.v || 0), 0);
      }

      // 5. Cálculo Unificado (Promedio 60 días)
      const totalUnitsSold = salesRecent + salesHistorical;
      const avgDailySales = round4(totalUnitsSold / daysToAnalyze);
      const demand7Days = Math.ceil(avgDailySales * 7);
      
      const currentUnitStock = Number(prod.stockMain) || 0;
      const unitsPerBulto = Number(prod.unitsPerBulto) || 1;
      
      // Si el stock actual no cubre la demanda de 7 días, sugerimos transformar
      if (currentUnitStock < demand7Days) {
        const shortfall = demand7Days - currentUnitStock;
        const suggestedBulks = Math.ceil(shortfall / unitsPerBulto);
        
        const bulkProduct = prod.bultoVariant as any;
        
        if (bulkProduct) {
          suggestions.push({
            unitProduct: {
              id: prod.id,
              title: prod.title,
              sku: prod.sku,
              stockMain: currentUnitStock,
              unitsPerBulto: unitsPerBulto
            },
            bulkProduct: {
              id: bulkProduct.id,
              title: bulkProduct.title,
              sku: bulkProduct.sku,
              stockMain: bulkProduct.stockMain // Usamos stockMain que es el disponible real
            },
            avgDailySales: avgDailySales.toFixed(2),
            demand7Days,
            suggestedBulks: Math.min(suggestedBulks, bulkProduct.stockMain || 0),
            limitReached: suggestedBulks > (bulkProduct.stockMain || 0)
          });
        }
      }
    }

    res.json({ suggestions });
  } catch (error) {
    console.error('Error en sugerencias de transformación:', error);
    res.status(500).json({ error: 'Error interno al calcular sugerencias.' });
  }
});

// POST /api/inventory-transformation/save-draft
// Guarda un borrador de transformación para ser procesado después
router.post('/save-draft', async (req: any, res) => {
  try {
    const user = req.user;
    if (!user || (user.collection !== 'admins' && user.collection !== 'supervisores')) {
      return res.status(403).json({ error: 'Acceso denegado.' });
    }

    const { items, notes } = req.body;

    const order = await payload.create({
      collection: 'transformation-orders',
      data: {
        status: 'pending',
        items: items.map((it: any) => ({
          unitProduct: it.unitId,
          bulkProduct: it.bulkId,
          qtyToTransform: it.qtyToTransform,
          unitsPerBulto: it.unitsPerBulto
        })),
        notes,
        processedBy: {
          relationTo: user.collection,
          value: user.id
        }
      }
    });

    res.json({ success: true, orderId: order.id });
  } catch (error) {
    console.error('Error al guardar borrador:', error);
    res.status(500).json({ error: 'Error al guardar la orden de transformación.' });
  }
});

// POST /api/inventory-transformation/execute
// Realiza la transformación física (salida de bulto, entrada de unidad)
router.post('/execute', async (req: any, res) => {
  const user = req.user;
  if (!user || (user.collection !== 'admins' && user.collection !== 'supervisores')) {
    return res.status(403).json({ error: 'Acceso denegado.' });
  }

  const { transformations, orderId } = req.body;

  if (!transformations || !Array.isArray(transformations)) {
    return res.status(400).json({ error: 'Datos de transformación inválidos.' });
  }

  // Lock atómico anti doble-ejecución: un retry del cliente (timeout con éxito real),
  // un doble click o dos pestañas re-ejecutaban toda la transformación (doble descargo
  // de bultos + doble cargo de unidades). Solo una request gana pending→processing.
  const getOrdersModel = () => (payload as any).collections['transformation-orders'].Model;
  let lockedOrder = false;
  if (orderId) {
    const locked = await getOrdersModel().findOneAndUpdate(
      { _id: orderId, status: 'pending' },
      { $set: { status: 'processing' } }
    );
    if (!locked) {
      return res.status(409).json({ error: 'La orden de transformación ya fue procesada o está en proceso. No se ejecutó nada.' });
    }
    lockedOrder = true;
  }

  const results = [];
  const batchId = orderId || `TR-${Date.now()}`;
  // Compensación best-effort: reversos de los movimientos ya aplicados si algo falla
  // a mitad (sin esto, el bulto salía y las unidades nunca entraban = stock perdido).
  const compensations: Array<{ product: any; type: 'in' | 'out'; quantity: number; lotNumber?: string }> = [];

  try {
    for (const trans of transformations) {
      const bulkId = trans.bulkId || trans.bulkProduct;
      const unitId = trans.unitId || trans.unitProduct;
      const qtyToSubtract = trans.qtyToTransform;
      const unitsPerBulto = trans.unitsPerBulto;

      // 2. Registrar Salida del Bulto (FEFO automático via Kardex)
      const outMov = await payload.create({
        collection: 'inventory-movements',
        req,
        data: {
          product: bulkId,
          type: 'out',
          concept: 'transformation_out',
          warehouse: 'MAIN', // Salida obligatoria de sala de ventas
          quantity: qtyToSubtract,
          referenceDocument: batchId,
          notes: `Transformación: Salida de ${qtyToSubtract} bultos.`,
          user: {
            relationTo: user.collection,
            value: user.id
          }
        }
      });
      // Reverso del OUT: 'in'+cancellation localiza este movimiento por referencia
      // y restaura los lotes exactos del bulto.
      compensations.push({ product: bulkId, type: 'in', quantity: qtyToSubtract });

      // 3. Registrar Entrada de Unidades (Heredando Lotes)
      const round4 = (num: number) => Math.round(num * 10000) / 10000;
      
      // Si el movimiento de salida generó desgloses por FEFO, los replicamos
      const allocations = (outMov as any).lotDetails || [];
      
      if (allocations.length > 0) {
        console.log(`[Transformation] Replicando ${allocations.length} lotes de bulto a unidades...`);
        for (const alloc of allocations) {
          const unitQty = round4(alloc.quantity * unitsPerBulto);
          
          // Extraemos el ID del lote (Payload puede devolverlo como objeto poblado o como string)
          const allocLotId = typeof alloc.lot === 'object' && alloc.lot !== null ? alloc.lot.id : alloc.lot;
          
          // Buscar info detallada del lote para obtener la fecha de vencimiento
          let lotInfo;
          if (allocLotId) {
            try {
              lotInfo = await payload.findByID({
                collection: 'inventory-lots',
                id: allocLotId,
                depth: 0
              });
            } catch (err) {
              console.warn(`[Transformation] No se encontró el lote ${allocLotId}`);
            }
          }

          await payload.create({
            collection: 'inventory-movements',
            req,
            data: {
              product: unitId,
              type: 'in',
              concept: 'transformation_in',
              warehouse: 'MAIN',
              quantity: unitQty,
              lotNumber: alloc.lotNumber,
              expiryDate: lotInfo?.expiryDate || undefined,
              referenceDocument: batchId,
              notes: `Transformación: Ingreso de ${unitQty} unidades (Lote: ${alloc.lotNumber}).`,
              user: {
                relationTo: user.collection,
                value: user.id
              }
            }
          });
          compensations.push({ product: unitId, type: 'out', quantity: unitQty, lotNumber: alloc.lotNumber });
        }
      } else {
        // Fallback: Si no hay lotes (no debería pasar con FEFO activo), entrada simple
        const totalUnitsEntry = round4(qtyToSubtract * unitsPerBulto);
        await payload.create({
          collection: 'inventory-movements',
          req,
          data: {
            product: unitId,
            type: 'in',
            concept: 'transformation_in',
            warehouse: 'MAIN',
            quantity: totalUnitsEntry,
            referenceDocument: batchId,
            notes: `Transformación: Ingreso de ${totalUnitsEntry} unidades (Sin Lote).`,
            user: {
              relationTo: user.collection,
              value: user.id
            }
          }
        });
        compensations.push({ product: unitId, type: 'out', quantity: totalUnitsEntry });
      }

      results.push({ id: unitId, status: 'success', statusMessage: 'Transformado con éxito' });
    }

    // 4. Si venía de una orden, marcarla como completada
    if (orderId) {
      await payload.update({
        collection: 'transformation-orders',
        id: orderId,
        data: {
          status: 'completed',
          processedAt: new Date().toISOString(),
          processedBy: {
            relationTo: user.collection,
            value: user.id
          }
        }
      });
    }

    res.json({ success: true, batchId, results });
  } catch (error: any) {
    console.error('Error ejecutando transformación. Compensando movimientos aplicados...', error);

    // Revertir en orden inverso lo que sí se aplicó (best-effort, sin transacción real).
    let compensationFailures = 0;
    for (const comp of compensations.reverse()) {
      try {
        let lotId: any = undefined;
        if (comp.type === 'out' && comp.lotNumber) {
          const lotsModel = (payload as any).collections['inventory-lots'].Model;
          const lotDoc = await lotsModel.findOne({ product: comp.product, lotNumber: comp.lotNumber, warehouse: 'MAIN' });
          lotId = lotDoc?._id?.toString();
        }
        await payload.create({
          collection: 'inventory-movements',
          req,
          data: {
            product: comp.product,
            type: comp.type,
            concept: 'cancellation',
            warehouse: 'MAIN',
            quantity: comp.quantity,
            lot: lotId,
            referenceDocument: `Reverso Transformación (fallo): ${batchId}`,
            user: { relationTo: user.collection, value: user.id },
            notes: `Compensación automática por fallo de la transformación ${batchId}.`,
          }
        });
      } catch (compErr) {
        compensationFailures++;
        console.error('[Transformation] No se pudo compensar un movimiento:', compErr);
      }
    }

    // Devolver la orden a 'pending' para permitir el reintento.
    if (lockedOrder) {
      try {
        await getOrdersModel().updateOne({ _id: orderId }, { $set: { status: 'pending' } });
      } catch (revertErr) {
        console.error(`[Transformation] No se pudo devolver la orden ${orderId} a 'pending':`, revertErr);
      }
    }

    res.status(500).json({
      error: 'Error interno durante el proceso de transformación. Los movimientos aplicados fueron revertidos.',
      compensated: compensations.length > 0,
      compensationFailures,
    });
  }
});

// GET /api/inventory-transformation/orders
// Obtiene órdenes de transformación (pendientes y completadas)
router.get('/orders', async (req: any, res) => {
  try {
    const { status } = req.query;
    const whereClause: any = {};
    if (status) {
      whereClause.status = { equals: status };
    }
    const orders = await payload.find({
      collection: 'transformation-orders',
      where: whereClause,
      limit: 50,
      sort: '-createdAt',
      depth: 1
    });
    res.json({ orders: orders.docs });
  } catch (error) {
    res.status(500).json({ error: 'Error al buscar órdenes.' });
  }
});

// GET /api/inventory-transformation/manual-search
// Permite buscar productos unidad para agregarlos manualmente al transformador
router.get('/manual-search', async (req: any, res) => {
  try {
    const { q } = req.query;
    if (!q) return res.json({ docs: [] });

    const products = await payload.find({
      collection: 'productos',
      where: {
        and: [
          { bultoVariant: { exists: true } },
          {
            or: [
              { title: { contains: q } },
              { sku: { contains: q } },
              { code: { contains: q } }
            ]
          }
        ]
      },
      limit: 10,
      depth: 1
    });

    res.json({ docs: products.docs });
  } catch (error) {
    res.status(500).json({ error: 'Error en búsqueda manual' });
  }
});

// POST /api/inventory-transformation/order/:id/reset
// Recupera una orden atascada en 'processing' (p.ej. si el proceso murió entre el
// lock y el fin de /execute). Verifica que NO se hayan aplicado movimientos de esta
// orden antes de devolverla a 'pending'; si los hubo, se niega (habría que anularla,
// no reintentarla). El update va por Local API → pasa el guard H-03.
router.post('/order/:id/reset', async (req: any, res) => {
  try {
    const user = req.user;
    if (!user || (user.collection !== 'admins' && user.collection !== 'supervisores')) {
      return res.status(403).json({ error: 'Acceso denegado.' });
    }
    const { id } = req.params;

    const order = await payload.findByID({ collection: 'transformation-orders', id, depth: 0 }).catch(() => null);
    if (!order) return res.status(404).json({ error: 'Orden no encontrada.' });
    if (order.status !== 'processing') {
      return res.status(400).json({ error: `Solo se puede recuperar una orden en 'processing' (estado actual: ${order.status}).` });
    }

    // ¿Se aplicó algo? Si hay movimientos con este referenceDocument, no es seguro reintentar.
    const movModel = (payload as any).collections['inventory-movements'].Model;
    const applied = await movModel.findOne({ referenceDocument: String(id) });
    if (applied) {
      return res.status(409).json({ error: 'La orden tiene movimientos aplicados; no se puede reintentar. Revise el Kardex y anúlela/regularícela manualmente.' });
    }

    await payload.update({ collection: 'transformation-orders', id, data: { status: 'pending' } });
    res.json({ success: true, message: 'Orden devuelta a Pendiente. Puede reintentar la transformación.' });
  } catch (error) {
    console.error('Error al recuperar orden de transformación:', error);
    res.status(500).json({ error: 'Error al recuperar la orden.' });
  }
});

// DELETE /api/inventory-transformation/order/:id
// Elimina un borrador de transformación
router.delete('/order/:id', async (req: any, res) => {
  try {
    const user = req.user;
    const { id } = req.params;

    if (!user || (user.collection !== 'admins' && user.collection !== 'supervisores')) {
      return res.status(403).json({ error: 'Acceso denegado.' });
    }

    await payload.delete({
      collection: 'transformation-orders',
      id
    });

    res.json({ success: true });
  } catch (error) {
    console.error('Error al eliminar orden:', error);
    res.status(500).json({ error: 'Error al eliminar la orden.' });
  }
});

export default router;
