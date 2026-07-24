import { Router } from 'express';
import payload from 'payload';

const router = Router();

const round2 = (val: any) => {
  const num = Number(val);
  return isNaN(num) ? val : Math.round(num * 100) / 100;
};

// GET /api/purchases/suggestion
// Sugiere compras basándose en el histórico de ventas de los últimos X días
router.get('/api/purchases/suggestion', async (req, res) => {
  try {
    const daysToAnalyze = Number(req.query.days) || 30; // Por defecto analizar últimos 30 días
    const leadTime = Number(req.query.leadTime) || 7;  // Por defecto 7 días de reposición
    const safetyFactor = 1.2; // 20% de stock de seguridad

    console.log(`[Suggestion] Iniciando análisis para ${daysToAnalyze} días con Lead Time de ${leadTime}...`);

    const dateThreshold = new Date();
    dateThreshold.setDate(dateThreshold.getDate() - daysToAnalyze);

    // 0. Cargar Data Diaria Histórica (SQL 2025-2026)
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
        console.log(`[Suggestion] Data diaria histórica cargada: ${Object.keys(historicalDaily).length} SKUs`);
      }
    } catch (e) {
      console.warn('[Suggestion] Error cargando históricos diarios:', e);
    }

    // Configuración de Fechas para Línea de Tiempo Continua
    const ERP_START_DATE = new Date('2026-03-23');
    const NOW = new Date();
    
    // Calcular cuántos días de data real tenemos en el ERP
    const erpDiffTime = Math.abs(NOW.getTime() - ERP_START_DATE.getTime());
    const erpAvailableDays = Math.floor(erpDiffTime / (1000 * 60 * 60 * 24));
    
    const modernDaysToQuery = Math.min(daysToAnalyze, erpAvailableDays);
    const historicalDaysNeeded = Math.max(0, daysToAnalyze - modernDaysToQuery);

    console.log(`[Suggestion] Timeline: ${modernDaysToQuery} días ERP + ${historicalDaysNeeded} días Histórico = ${daysToAnalyze} días totales.`);

    // 1. OBTENER MAPEOS EN MEMORIA DE FORMA QUIRÚRGICA
    console.log('[Suggestion] Cargando mapeos de combos y relaciones Unidad-Bulto...');
    
    // A. Cargar todos los Combos (usando depth: 0 para ahorrar RAM)
    const combosRes = await payload.find({
      collection: 'productos',
      where: { isCombo: { equals: true } },
      limit: 1000,
      depth: 0
    });

    // B. Cargar todas las Unidades sueltas vinculadas a bulto
    const retailUnitsRes = await payload.find({
      collection: 'productos',
      where: { bultoVariant: { exists: true } },
      limit: 2000,
      depth: 0
    });

    // C. Cargar códigos de componentes e IDs parentales requeridos
    const requiredProductIds = new Set<string>();
    combosRes.docs.forEach((c: any) => {
      (c.comboProducts || []).forEach((item: any) => {
        const pRef = Array.isArray(item.product) ? item.product[0] : item.product;
        const pId = (typeof pRef === 'object' && pRef !== null) ? pRef.id : pRef;
        if (pId) requiredProductIds.add(pId);
      });
    });
    retailUnitsRes.docs.forEach((u: any) => {
      const pRef = Array.isArray(u.bultoVariant) ? u.bultoVariant[0] : u.bultoVariant;
      const pId = (typeof pRef === 'object' && pRef !== null) ? pRef.id : pRef;
      if (pId) requiredProductIds.add(pId);
    });

    let additionalProducts: any[] = [];
    if (requiredProductIds.size > 0) {
      const addRes = await payload.find({
        collection: 'productos',
        where: { id: { in: Array.from(requiredProductIds) } },
        limit: 2000,
        depth: 0
      });
      additionalProducts = addRes.docs;
    }

    // D. Construir mapas de correspondencias de código a ID, e ID a código
    const codeToId: Record<string, string> = {};
    const idToCode: Record<string, string> = {};

    const registerProductMaps = (p: any) => {
      if (p.code) {
        codeToId[p.code] = p.id;
        idToCode[p.id] = p.code;
      }
    };
    combosRes.docs.forEach(registerProductMaps);
    retailUnitsRes.docs.forEach(registerProductMaps);
    additionalProducts.forEach(registerProductMaps);

    // E. Mapas finales
    const comboMapById: Record<string, Array<{id: string, code: string, qty: number}>> = {};
    const comboMapByCode: Record<string, Array<{id: string, code: string, qty: number}>> = {};
    const unitToBulkMapById: Record<string, { parentId: string, parentCode: string, capacity: number }> = {};
    const unitToBulkMapByCode: Record<string, { parentId: string, parentCode: string, capacity: number }> = {};

    combosRes.docs.forEach((c: any) => {
      const components = (c.comboProducts || []).map((item: any) => {
        const pRef = Array.isArray(item.product) ? item.product[0] : item.product;
        const pId = (typeof pRef === 'object' && pRef !== null) ? pRef.id : pRef;
        const pCode = idToCode[pId] || '';
        return {
          id: pId,
          code: pCode,
          qty: Number(item.quantity) || 1
        };
      });
      comboMapById[c.id] = components;
      if (c.code) comboMapByCode[c.code] = components;
    });

    retailUnitsRes.docs.forEach((u: any) => {
      const pRef = Array.isArray(u.bultoVariant) ? u.bultoVariant[0] : u.bultoVariant;
      const parentId = (typeof pRef === 'object' && pRef !== null) ? pRef.id : pRef;
      const parentCode = idToCode[parentId] || '';
      const capacity = Number(u.unitsPerBulto) || 1;

      if (parentId) {
        unitToBulkMapById[u.id] = { parentId, parentCode, capacity };
        if (u.code) {
          unitToBulkMapByCode[u.code] = { parentId, parentCode, capacity };
        }
      }
    });

    // 2. Obtener todas las órdenes facturadas en el periodo reciente (MERN) en LOTES
    console.log('[Suggestion] Cargando ventas recientes de MERN (órdenes) en lotes...');
    const FACTURADO_ID = '6938caf5d53520e0e78eb852';
    const productSales: Record<string, number> = {};
    let orderPage = 1;
    let hasMoreOrders = true;

    // Cota inferior de la ventana moderna: la más TARDÍA entre dateThreshold y
    // ERP_START_DATE. Sin la cota de ERP_START_DATE, órdenes migradas/backfilled con
    // createdAt anterior al arranque del ERP se contarían en moderno Y en el histórico
    // legacy (que cubre hasta 2026-03-22) → doble conteo.
    const modernWindowStart = dateThreshold > ERP_START_DATE ? dateThreshold : ERP_START_DATE;
    while (hasMoreOrders) {
      const ordersBatch = await payload.find({
        collection: 'ordenes',
        where: {
          status: { equals: FACTURADO_ID },
          // createdAt (fecha real de la venta), no updatedAt: una orden vieja editada
          // hoy entraba a la ventana reciente e inflaba la demanda del periodo.
          createdAt: { greater_than_equal: modernWindowStart.toISOString() }
        },
        limit: 500, // Procesamos de 500 en 500 para evitar OOM
        page: orderPage,
        sort: 'id',
        depth: 0,
      });

      // 3. Mapear ventas recientes por producto (distribuyendo combos y traduciendo unidades a bultos)
      ordersBatch.docs.forEach((order: any) => {
        (order.products || []).forEach((item: any) => {
          const productRef = Array.isArray(item.product) ? item.product[0] : item.product;
          const prodId = (typeof productRef === 'object' && productRef !== null) ? productRef.id : productRef;
          const qty = Number(item.quantity) || 0;
          
          if (prodId && qty > 0) {
            if (comboMapById[prodId]) {
              // Es un combo, distribuir
              comboMapById[prodId].forEach((comp) => {
                const compQty = qty * comp.qty;
                if (unitToBulkMapById[comp.id]) {
                  const mapping = unitToBulkMapById[comp.id];
                  productSales[mapping.parentId] = (productSales[mapping.parentId] || 0) + (compQty / mapping.capacity);
                } else {
                  productSales[comp.id] = (productSales[comp.id] || 0) + compQty;
                }
              });
            } else {
              // Producto normal
              if (unitToBulkMapById[prodId]) {
                const mapping = unitToBulkMapById[prodId];
                productSales[mapping.parentId] = (productSales[mapping.parentId] || 0) + (qty / mapping.capacity);
              } else {
                productSales[prodId] = (productSales[prodId] || 0) + qty;
              }
            }
          }
        });
      });

      if (ordersBatch.hasNextPage) {
        orderPage++;
      } else {
        hasMoreOrders = false;
      }
    }

    // 4. Pre-distribuir históricos (Legacy JSON) traduciendo combos y unidades detal a bulto
    const distributedHistoricalDaily: Record<string, Array<{d: string, v: number}>> = {};
    Object.keys(historicalDaily).forEach((code) => {
      const sales = historicalDaily[code] || [];
      if (sales.length === 0) return;

      const isCombo = comboMapByCode[code] !== undefined;

      if (isCombo) {
        const components = comboMapByCode[code];
        sales.forEach((sale) => {
          components.forEach((comp) => {
            const compQty = (sale.v || 0) * comp.qty;
            if (comp.code) {
              if (unitToBulkMapByCode[comp.code]) {
                const mapping = unitToBulkMapByCode[comp.code];
                if (!distributedHistoricalDaily[mapping.parentCode]) {
                  distributedHistoricalDaily[mapping.parentCode] = [];
                }
                distributedHistoricalDaily[mapping.parentCode].push({
                  d: sale.d,
                  v: compQty / mapping.capacity
                });
              } else {
                if (!distributedHistoricalDaily[comp.code]) {
                  distributedHistoricalDaily[comp.code] = [];
                }
                distributedHistoricalDaily[comp.code].push({
                  d: sale.d,
                  v: compQty
                });
              }
            }
          });
        });
      } else {
        sales.forEach((sale) => {
          const qty = sale.v || 0;
          if (unitToBulkMapByCode[code]) {
            const mapping = unitToBulkMapByCode[code];
            if (!distributedHistoricalDaily[mapping.parentCode]) {
              distributedHistoricalDaily[mapping.parentCode] = [];
            }
            distributedHistoricalDaily[mapping.parentCode].push({
              d: sale.d,
              v: qty / mapping.capacity
            });
          } else {
            if (!distributedHistoricalDaily[code]) {
              distributedHistoricalDaily[code] = [];
            }
            distributedHistoricalDaily[code].push({
              d: sale.d,
              v: qty
            });
          }
        });
      }
    });

    // 4.5 Cantidades EN TRÁNSITO: pendientes de recibir en OCs abiertas.
    // Sin esto, generar una OC desde esta misma vista y recargar volvía a sugerir
    // la misma compra (doble pedido).
    const inTransitMap: Record<string, number> = {};
    let poPage = 1;
    let hasMorePOs = true;
    while (hasMorePOs) {
      const poBatch = await payload.find({
        collection: 'purchase-orders',
        where: {
          status: { in: ['draft', 'sent', 'partial'] }
        },
        limit: 500,
        page: poPage,
        sort: 'id',
        depth: 0,
      });
      poBatch.docs.forEach((po: any) => {
        (po.items || []).forEach((item: any) => {
          const productRef = Array.isArray(item.product) ? item.product[0] : item.product;
          const prodId = (typeof productRef === 'object' && productRef !== null) ? productRef.id : productRef;
          // pendingQuantity si existe; si no, lo pedido menos lo ya recibido
          const pending = item.pendingQuantity !== undefined && item.pendingQuantity !== null
            ? Number(item.pendingQuantity) || 0
            : Math.max(0, (Number(item.quantity) || 0) - (Number(item.receivedQuantity) || 0));
          if (!prodId || pending <= 0) return;

          // Distribuir igual que la demanda: si la OC pide un combo o una unidad detal,
          // el tránsito debe acreditarse al MISMO producto/espacio que el sugerido
          // (el bulto padre, dividido por capacity). Si no, el inTransit queda huérfano.
          if (comboMapById[prodId]) {
            comboMapById[prodId].forEach((comp) => {
              const compQty = pending * comp.qty;
              if (unitToBulkMapById[comp.id]) {
                const mapping = unitToBulkMapById[comp.id];
                inTransitMap[mapping.parentId] = (inTransitMap[mapping.parentId] || 0) + (compQty / mapping.capacity);
              } else {
                inTransitMap[comp.id] = (inTransitMap[comp.id] || 0) + compQty;
              }
            });
          } else if (unitToBulkMapById[prodId]) {
            const mapping = unitToBulkMapById[prodId];
            inTransitMap[mapping.parentId] = (inTransitMap[mapping.parentId] || 0) + (pending / mapping.capacity);
          } else {
            inTransitMap[prodId] = (inTransitMap[prodId] || 0) + pending;
          }
        });
      });
      hasMorePOs = poBatch.hasNextPage;
      poPage++;
    }

    // 5. Obtener los productos del inventario y calcular sugerencias en lotes
    const supplierFilter = req.query.supplier ? { supplier: { equals: req.query.supplier } } : {};
    const categoryFilter = req.query.category ? { categories: { equals: req.query.category } } : {};
    
    let page = 1;
    let hasMore = true;

    let totalInvestment = 0;
    let highUrgencyItems = 0;
    const suggestions: any[] = [];
    let totalItemsAnalyzed = 0;

    console.log('[Suggestion] Procesando productos y calculando sugeridos en lotes para evitar OOM...');

    while (hasMore) {
      const productsBatch = await payload.find({
        collection: 'productos',
        where: {
          and: [
            supplierFilter,
            categoryFilter,
            { isCombo: { not_equals: true } }
          ].filter(f => Object.keys(f).length > 0)
        },
        limit: 500, // Lote de 500
        page: page,
        sort: 'id',
        depth: 0,
      });

      // Filtrar detallistas con padre bultoVariant
      const filteredDocs = productsBatch.docs.filter((prod: any) => !prod.bultoVariant);
      totalItemsAnalyzed += filteredDocs.length;

      // 6. Calcular sugerido directamente aquí y solo guardar lo necesario
      filteredDocs.forEach((prod: any) => {
        // A. Ventas Recientes (ERP 2026)
        const salesRecent = productSales[prod.id] || 0;
        
        // B. Ventas Históricas (Legacy SQL) filtradas por rango exacto
        let salesHistorical = 0;
        const skuHistory = distributedHistoricalDaily[prod.code] || [];
        if (historicalDaysNeeded > 0 && skuHistory.length > 0) {
          const histStartStr = dateThreshold.toISOString().split('T')[0];
          const histEndStr = '2026-03-22';
          
          salesHistorical = skuHistory
            .filter((curr: any) => curr.d >= histStartStr && curr.d <= histEndStr)
            .reduce((acc, curr) => acc + (curr.v || 0), 0);
        }

        // C. Velocidad Unificada (Venta Total Lineal / Días Solicitados)
        const totalUnitsSold = salesRecent + salesHistorical;
        const combinedVelocity = totalUnitsSold / daysToAnalyze;
        
        // Calcular métricas individuales para el frontend
        const recentVelocity = salesRecent / (modernDaysToQuery || 1);
        const histVelocity = salesHistorical / (historicalDaysNeeded || 1);

        const targetStock = (combinedVelocity * leadTime) * safetyFactor;
        const currentAvailability = (prod.stockMain || 0) + (prod.stockReception || 0) + (prod.stockShowroom || 0);
        const inTransit = inTransitMap[prod.id] || 0;

        // Lo que ya viene en camino cuenta como cobertura: no volver a sugerirlo.
        let suggestionQty = targetStock - currentAvailability - inTransit;
        if (suggestionQty < 0) suggestionQty = 0;

        const finalSuggestion = Math.ceil(suggestionQty);
        const productCost = prod.lastPurchaseCost || 0;

        if (finalSuggestion > 0) {
          totalInvestment += (finalSuggestion * productCost);
        }

        let urgency: 'low' | 'medium' | 'high' = 'low';
        if (currentAvailability <= 0 && finalSuggestion > 0) {
          urgency = 'high';
          highUrgencyItems++;
        }
        else if (currentAvailability < (targetStock / 2) && finalSuggestion > 0) urgency = 'medium';

        if (finalSuggestion > 0 || req.query.showAll === 'true') {
          suggestions.push({
            id: prod.id,
            name: prod.title,
            code: prod.code,
            price: prod.price,
            cost: productCost,
            supplier: prod.supplier,
            stockMain: prod.stockMain || 0,
            stockReception: prod.stockReception || 0,
            stockShowroom: prod.stockShowroom || 0,
            totalStock: currentAvailability,
            inTransit,
            recentVelocity: round2(recentVelocity),
            historicalVelocity: round2(histVelocity),
            combinedVelocity: round2(combinedVelocity),
            projectedMonthlySales: Math.ceil(combinedVelocity * 30),
            targetStock: Math.ceil(targetStock),
            suggested: finalSuggestion,
            urgency,
          });
        }
      });

      if (productsBatch.hasNextPage) {
        page++;
      } else {
        hasMore = false;
      }
    }

    console.log(`[Suggestion] Cálculo completado. ${suggestions.length} items requieren compra.`);

    suggestions.sort((a: any, b: any) => {
      const weights = { high: 3, medium: 2, low: 1 };
      if (weights[b.urgency as keyof typeof weights] !== weights[a.urgency as keyof typeof weights]) {
        return weights[b.urgency as keyof typeof weights] - weights[a.urgency as keyof typeof weights];
      }
      return b.combinedVelocity - a.combinedVelocity;
    });

    return res.json({ 
      success: true, 
      daysAnalyzed: daysToAnalyze, 
      modernDays: modernDaysToQuery,
      historicalDays: historicalDaysNeeded,
      totalItemsAnalyzed: totalItemsAnalyzed,
      totalItemsNeeded: suggestions.filter(s => s.suggested > 0).length,
      totalInvestment: round2(totalInvestment),
      highUrgencyItems,
      usingHistoricalData: Object.keys(historicalDaily).length > 0,
      suggestions 
    });

  } catch (error: any) {
    console.error('[Suggestion] Error fatal:', error);
    return res.status(500).json({ error: error.message });
  }
});

// POST /api/purchases/bulk-po
// Toma una lista de sugeridos y genera una Orden de Compra borrador
router.post('/api/purchases/bulk-po', async (req, res) => {
  try {
    const { supplierId, items } = req.body;

    if (!supplierId || !items || items.length === 0) {
      return res.status(400).json({ error: 'Faltan datos (proveedor o items)' });
    }

    // Generar correlativo OC-XXXX
    // Buscamos sin filtro para tener la secuencia global
    const lastPO = await payload.find({
      collection: 'purchase-orders',
      sort: '-createdAt',
      limit: 1,
      depth: 0,
    });
    
    let count = 1;
    if (lastPO.docs.length > 0) {
      const match = (lastPO.docs[0].poNumber || '').match(/(\d+)/);
      if (match) count = parseInt(match[0]) + 1;
    }
    const poNumber = `OC-${String(count).padStart(4, '0')}`;

    console.log(`[Suggestion] Generando OC ${poNumber} para proveedor ${supplierId}...`);

    const newPO = await payload.create({
      collection: 'purchase-orders',
      data: {
        poNumber,
        supplier: supplierId,
        date: new Date().toISOString(),
        status: 'draft',
        items: items.map((it: any) => ({
          product: it.id,
          quantity: it.suggested,
          estimatedCost: it.cost || 0,
        })),
        notes: `Generado automáticamente por el Sugerido Inteligente (${new Date().toLocaleDateString()}).`,
      }
    });

    return res.json({ success: true, po: newPO });

  } catch (error: any) {
    console.error('[BulkPO] Error:', error);
    return res.status(500).json({ error: error.message });
  }
});

export default router;
