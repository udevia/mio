import express, { Request, Response } from 'express';
import payload from 'payload';
import { logAudit } from '../hooks/audit';

const router = express.Router();

// Defensa en profundidad: el server monta este router con requirePermission
// ("inventory","update"), pero si alguien lo montara sin ese gate, ningún
// anónimo debe poder reescribir el ledger.
router.use((req: any, res: Response, next: any) => {
  if (!(req as any).user) {
    return res.status(403).json({ error: 'Acceso denegado.' });
  }
  return next();
});

const round4 = (val: any) => {
  const num = Number(val);
  return isNaN(num) ? val : Math.round(num * 10000) / 10000;
};

// =============================================================================
// GET /api/inventory-fix/product/:id
// Devuelve todos los movimientos de Kardex de un producto específico,
// ordenados del más antiguo al más nuevo (para la vista previa del Corrector).
// =============================================================================
router.get('/product/:id', async (req: Request, res: Response) => {
  try {
    const productId = req.params.id;

    if (!productId) {
      return res.status(400).json({ error: 'Se requiere el ID del producto.' });
    }

    const movementsResult = await payload.find({
      collection: 'inventory-movements',
      where: { product: { equals: productId } },
      limit: 10000,
      sort: 'createdAt', // Orden cronológico estricto: más antiguo primero
      depth: 0,
    });

    return res.json({
      productId,
      totalMovements: movementsResult.totalDocs,
      movements: movementsResult.docs,
    });
  } catch (error: any) {
    console.error(`[inventory-fix/product] Error:`, error);
    return res.status(500).json({ error: `Error al obtener movimientos: ${error.message}` });
  }
});

// =============================================================================
// GET /api/inventory-fix/scan
// Escaneo global: detecta discrepancias matemáticas entre el stock del producto
// maestro y el último valor del Kardex, así como saltos de secuencia.
// =============================================================================
router.get('/scan', async (req: Request, res: Response) => {
  try {
    const productsResult = await payload.find({
      collection: 'productos',
      limit: 10000,
      depth: 0,
    });

    const inconsistencies: any[] = [];
    const lotsModel = (payload as any).collections['inventory-lots'].Model;

    for (const product of productsResult.docs as any[]) {
      const productId = product.id;

      // Traer los movimientos ordenados cronológicamente
      const movResult = await payload.find({
        collection: 'inventory-movements',
        where: { product: { equals: productId } },
        limit: 10000,
        sort: 'createdAt',
        depth: 0,
      });

      const movements = movResult.docs as any[];

      // Reconstruir saldos por almacén
      let runMain = 0;
      let runReception = 0;
      let runShowroom = 0;
      let runDamaged = 0;
      let runGlobal = 0;
      
      let prevSeq = 0;
      let hasFracture = false;
      let fractureDetails: any = null;

      for (const mov of movements) {
        const qty = Number(mov.quantity) || 0;
        const delta = mov.type === 'in' ? Math.abs(qty) : -Math.abs(qty);
        const wh = mov.warehouse || 'MAIN';

        // Acumular en el almacén correspondiente
        if (wh === 'MAIN') runMain = round4(runMain + delta);
        else if (wh === 'RECEPTION') runReception = round4(runReception + delta);
        else if (wh === 'SHOWROOM') runShowroom = round4(runShowroom + delta);
        else if (wh === 'DAMAGED') runDamaged = round4(runDamaged + delta);
        
        runGlobal = round4(runGlobal + delta);

        // Detectar saltos de secuencia
        const seq = Number(mov.sequenceNumber) || 0;
        if (prevSeq > 0 && seq > 0 && seq !== prevSeq + 1) {
          hasFracture = true;
          fractureDetails = { at: mov.createdAt, gap: seq - prevSeq - 1 };
        }
        prevSeq = seq;
      }

      // Comparar contra campos maestros del producto
      const diffs: string[] = [];
      if (runMain !== round4(product.stockMain || 0)) diffs.push(`Sala: ${product.stockMain} != ${runMain}`);
      if (runReception !== round4(product.stockReception || 0)) diffs.push(`Rec: ${product.stockReception} != ${runReception}`);
      if (runShowroom !== round4(product.stockShowroom || 0)) diffs.push(`Show: ${product.stockShowroom} != ${runShowroom}`);
      if (runDamaged !== round4(product.stockDamaged || 0)) diffs.push(`Dañ: ${product.stockDamaged} != ${runDamaged}`);
      if (runGlobal !== round4(product.quantity || 0)) diffs.push(`Global: ${product.quantity} != ${runGlobal}`);

      // Reconciliar bucket del producto vs suma de lotes por almacén.
      // Un descuadre aquí (aunque bucket==kardex) significa que el ledger de lotes
      // se desincronizó del maestro (p.ej. lotes negativos, entradas sin lote legacy).
      const lotAgg = await lotsModel.aggregate([
        { $match: { product: productId } },
        { $group: { _id: '$warehouse', qty: { $sum: '$quantity' } } },
      ]);
      const lotByWh: Record<string, number> = { MAIN: 0, RECEPTION: 0, SHOWROOM: 0, DAMAGED: 0 };
      for (const g of lotAgg) lotByWh[g._id || 'MAIN'] = round4(g.qty || 0);
      const lotDiffs: string[] = [];
      if (lotByWh.MAIN !== round4(product.stockMain || 0)) lotDiffs.push(`Sala lotes: ${product.stockMain} != ${lotByWh.MAIN}`);
      if (lotByWh.RECEPTION !== round4(product.stockReception || 0)) lotDiffs.push(`Rec lotes: ${product.stockReception} != ${lotByWh.RECEPTION}`);
      if (lotByWh.SHOWROOM !== round4(product.stockShowroom || 0)) lotDiffs.push(`Show lotes: ${product.stockShowroom} != ${lotByWh.SHOWROOM}`);
      if (lotByWh.DAMAGED !== round4(product.stockDamaged || 0)) lotDiffs.push(`Dañ lotes: ${product.stockDamaged} != ${lotByWh.DAMAGED}`);
      const hasNegativeLot = lotAgg.some((g: any) => Number(g.qty) < 0);

      if (diffs.length > 0 || lotDiffs.length > 0 || hasFracture) {
        const allDiffs = [...diffs, ...lotDiffs];
        // Prioridad de tipo: fractura de secuencia > descuadre kardex > descuadre lotes.
        const type = hasFracture ? 'FRACTURA' : (diffs.length > 0 ? 'WAREHOUSE_MISMATCH' : 'LOT_MISMATCH');
        inconsistencies.push({
          id: productId,
          title: product.title,
          sku: product.sku,
          type,
          details: allDiffs.join(' | '),
          masterData: {
            main: product.stockMain,
            rec: product.stockReception,
            show: product.stockShowroom,
            dam: product.stockDamaged,
            total: product.quantity
          },
          kardexData: {
            main: runMain,
            rec: runReception,
            show: runShowroom,
            dam: runDamaged,
            total: runGlobal
          },
          lotData: lotByWh,
          hasNegativeLot,
          fractureDetails: hasFracture ? fractureDetails : null,
        });
      }
    }

    return res.json({
      count: inconsistencies.length,
      inconsistencies,
    });
  } catch (error: any) {
    console.error(`[inventory-fix/scan] Error:`, error);
    return res.status(500).json({ error: `Error en escaneo: ${error.message}` });
  }
});

router.post('/bulk-fix', async (req: Request, res: Response) => {
  try {
    const { productIds } = req.body;
    if (!Array.isArray(productIds) || productIds.length === 0) return res.status(400).json({ error: 'Faltan productIds.' });

    let fixedCount = 0;
    const errors: string[] = [];

    for (const productId of productIds) {
      try {
        const movResult = await payload.find({
          collection: 'inventory-movements',
          where: { product: { equals: productId } },
          limit: 10000,
          sort: 'createdAt',
          depth: 0,
        });

        const movements = movResult.docs as any[];
        let runM = 0, runR = 0, runS = 0, runD = 0, runG = 0;

        for (const mov of movements) {
          const qty = Number(mov.quantity) || 0;
          const delta = mov.type === 'in' ? Math.abs(qty) : -Math.abs(qty);
          const wh = mov.warehouse || 'MAIN';
          if (wh === 'MAIN') runM = round4(runM + delta);
          else if (wh === 'RECEPTION') runR = round4(runR + delta);
          else if (wh === 'SHOWROOM') runS = round4(runS + delta);
          else if (wh === 'DAMAGED') runD = round4(runD + delta);
          runG = round4(runG + delta);
        }

        await payload.update({
          collection: 'productos',
          id: productId,
          data: {
            stockMain: runM,
            stockReception: runR,
            stockShowroom: runS,
            stockDamaged: runD,
            quantity: runG
          },
        });
        fixedCount++;
      } catch (err: any) {
        errors.push(`${productId}: ${err.message}`);
      }
    }
    logAudit({ collectionSlug: 'productos', operation: 'update', req, changes: { bulkFix: { after: `${fixedCount} productos corregidos` } }, sourceOverride: 'raw_mongo' });
    return res.json({ success: true, fixedCount, errors });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
});

router.post('/recalculate', async (req: Request, res: Response) => {
  try {
    const { productId, initialMain, initialRec, initialShow, initialDam, correctedInitialStock } = req.body;
    if (!productId) return res.status(400).json({ error: 'Falta productId.' });

    // Fallback: Si el frontend envía 'correctedInitialStock', usarlo como 'initialMain'
    const startMain = initialMain !== undefined ? initialMain : (correctedInitialStock !== undefined ? correctedInitialStock : 0);

    const movResult = await payload.find({
      collection: 'inventory-movements',
      where: { product: { equals: productId } },
      limit: 10000,
      sort: 'createdAt',
      depth: 0,
    });

    const movements = movResult.docs as any[];
    if (movements.length === 0) return res.status(400).json({ error: 'Sin historial.' });

    let runM = round4(Number(startMain) || 0);
    let runR = round4(Number(initialRec) || 0);
    let runS = round4(Number(initialShow) || 0);
    let runD = round4(Number(initialDam) || 0);
    let runG = round4(runM + runR + runS + runD);
    
    let seq = 0;
    const movModel = (payload as any).collections['inventory-movements'].Model;

    for (const mov of movements) {
      seq++;
      const qty = Number(mov.quantity) || 0;
      const delta = mov.type === 'in' ? Math.abs(qty) : -Math.abs(qty);
      const wh = mov.warehouse || 'MAIN';

      const globalPrev = runG;
      let whPrev = 0;

      if (wh === 'MAIN') { whPrev = runM; runM = round4(runM + delta); }
      else if (wh === 'RECEPTION') { whPrev = runR; runR = round4(runR + delta); }
      else if (wh === 'SHOWROOM') { whPrev = runS; runS = round4(runS + delta); }
      else if (wh === 'DAMAGED') { whPrev = runD; runD = round4(runD + delta); }
      
      runG = round4(runG + delta);

      await movModel.updateOne(
        { _id: mov.id },
        {
          $set: {
            previousStock: globalPrev,
            newStock: runG,
            warehousePreviousStock: whPrev,
            warehouseNewStock: round4(whPrev + delta),
            sequenceNumber: seq,
          }
        }
      );
    }

    await payload.update({
      collection: 'productos',
      id: productId,
      data: {
        stockMain: runM,
        stockReception: runR,
        stockShowroom: runS,
        stockDamaged: runD,
        quantity: runG,
        kardexSequence: seq
      },
    });

    logAudit({ collectionSlug: 'productos', docId: String(productId), operation: 'update', req, changes: { recalculoKardex: { after: `finalStock=${runG}` } }, sourceOverride: 'raw_mongo' });
    return res.json({ success: true, finalStock: runG });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
});

router.post('/initialize', async (req: Request, res: Response) => {
  try {
    const { productId, warehouse } = req.body;
    if (!productId) return res.status(400).json({ error: 'Falta productId.' });

    const product = await payload.findByID({ collection: 'productos', id: productId, depth: 0 }) as any;
    if (!product) return res.status(404).json({ error: 'Producto no encontrado.' });

    const wh = warehouse || 'MAIN';
    // Determinar qué stock usar como inicial
    const fieldMap: any = { MAIN: 'stockMain', RECEPTION: 'stockReception', SHOWROOM: 'stockShowroom', DAMAGED: 'stockDamaged' };
    const stockVal = round4(Number(product[fieldMap[wh]] || product.quantity) || 0);

    await payload.create({
      collection: 'inventory-movements',
      data: {
        product: productId,
        type: 'in',
        concept: 'initial_balance',
        warehouse: wh,
        quantity: stockVal,
        referenceDocument: 'Saldo Inicial Multi-Almacén',
        notes: `Inicialización de stock en almacén ${wh}.`,
      },
      overrideAccess: true,
    });

    logAudit({ collectionSlug: 'productos', docId: String(productId), operation: 'update', req, changes: { initializeStock: { after: stockVal } }, sourceOverride: 'raw_mongo' });
    return res.json({ success: true, initialStock: stockVal });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
});

router.get('/rebuild-kardex', async (req: Request, res: Response) => {
  try {
    const result = await payload.find({ collection: 'productos', limit: 10000, depth: 0 });
    const products = result.docs as any[];
    const summary = { totalProducts: products.length, fixed: 0, errors: [] as string[] };

    for (const prod of products) {
      try {
        const movResult = await payload.find({
          collection: 'inventory-movements',
          where: { product: { equals: prod.id } },
          limit: 10000,
          sort: 'createdAt',
          depth: 0,
        });

        const movements = movResult.docs as any[];
        const movModel = (payload as any).collections['inventory-movements'].Model;

        let runM = 0, runR = 0, runS = 0, runD = 0, runG = 0, seq = 0;

        for (const mov of movements) {
          seq++;
          const qty = Number(mov.quantity) || 0;
          const delta = mov.type === 'in' ? Math.abs(qty) : -Math.abs(qty);
          const wh = mov.warehouse || 'MAIN';
          
          let whPrev = 0;
          const globalPrev = runG;

          if (wh === 'MAIN') { whPrev = runM; runM = round4(runM + delta); }
          else if (wh === 'RECEPTION') { whPrev = runR; runR = round4(runR + delta); }
          else if (wh === 'SHOWROOM') { whPrev = runS; runS = round4(runS + delta); }
          else if (wh === 'DAMAGED') { whPrev = runD; runD = round4(runD + delta); }
          runG = round4(runG + delta);

          await movModel.updateOne(
            { _id: mov.id },
            {
              $set: {
                previousStock: globalPrev,
                newStock: runG,
                warehousePreviousStock: whPrev,
                warehouseNewStock: round4(whPrev + delta),
                sequenceNumber: seq,
              }
            }
          );
        }

        await payload.update({
          collection: 'productos',
          id: prod.id,
          data: { stockMain: runM, stockReception: runR, stockShowroom: runS, stockDamaged: runD, quantity: runG, kardexSequence: seq }
        });
        summary.fixed++;
      } catch (err: any) {
        summary.errors.push(`${prod.id}: ${err.message}`);
      }
    }

    // Auditoría: reconstrucción global del ledger con Mongo crudo (bypass de hooks).
    // Era el único endpoint mutador sin rastro.
    logAudit({
      collectionSlug: 'productos',
      operation: 'update',
      req,
      changes: { rebuildKardex: { after: `${summary.fixed}/${summary.totalProducts} productos reconstruidos, ${summary.errors.length} errores` } },
      sourceOverride: 'raw_mongo',
    });

    return res.json({ success: true, summary });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
});

export default router;
