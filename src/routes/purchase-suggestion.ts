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

    // 1. Obtener todas las órdenes facturadas en el periodo reciente (MERN)
    const FACTURADO_ID = '6938caf5d53520e0e78eb852';
    const orders = await payload.find({
      collection: 'ordenes',
      where: {
        status: { equals: FACTURADO_ID },
        updatedAt: { greater_than: dateThreshold.toISOString() }
      },
      limit: 10000,
      depth: 0,
    });

    // 2. Mapear ventas recientes por producto
    const productSales: Record<string, number> = {};
    orders.docs.forEach((order: any) => {
      (order.products || []).forEach((item: any) => {
        const productRef = Array.isArray(item.product) ? item.product[0] : item.product;
        const prodId = (typeof productRef === 'object' && productRef !== null) ? productRef.id : productRef;
        
        if (prodId) {
          productSales[prodId] = (productSales[prodId] || 0) + (Number(item.quantity) || 0);
        }
      });
    });

    // 3. Obtener los productos del inventario
    const supplierFilter = req.query.supplier ? { supplier: { equals: req.query.supplier } } : {};
    
    const products = await payload.find({
      collection: 'productos',
      where: {
        ...supplierFilter
      },
      limit: 30000, 
      depth: 0,
    });
    
    let totalInvestment = 0;
    let highUrgencyItems = 0;

    // 4. Calcular sugerido usando Línea de Tiempo Unificada
    const suggestions = products.docs.map((prod: any) => {
      // A. Ventas Recientes (ERP 2026)
      const salesRecent = productSales[prod.id] || 0;
      
      // B. Ventas Históricas (Legacy SQL)
      // Tomamos los últimos 'historicalDaysNeeded' del archivo JSON para este SKU
      let salesHistorical = 0;
      const skuHistory = historicalDaily[prod.code] || [];
      if (historicalDaysNeeded > 0 && skuHistory.length > 0) {
        // En un escenario ideal compararíamos fechas exactas segun lo pedido (ej. del 05-03 al 21-03)
        // Por simplicidad y performance, tomamos los últimos registros que sumen el periodo pedido
        // El JSON ya viene ordenado por fecha de forma ascendente
        const lastDaysOfHistory = skuHistory.slice(-historicalDaysNeeded);
        salesHistorical = lastDaysOfHistory.reduce((acc, curr) => acc + (curr.v || 0), 0);
      }

      // C. Velocidad Unificada (Venta Total Lineal / Días Solicitados)
      const totalUnitsSold = salesRecent + salesHistorical;
      const combinedVelocity = totalUnitsSold / daysToAnalyze;
      
      // Calcular métricas individuales para el frontend
      const recentVelocity = salesRecent / (modernDaysToQuery || 1);
      const histVelocity = salesHistorical / (historicalDaysNeeded || 1);

      const targetStock = (combinedVelocity * leadTime) * safetyFactor;
      const currentAvailability = (prod.stockMain || 0) + (prod.stockReception || 0);
      
      let suggestionQty = targetStock - currentAvailability;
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

      return {
        id: prod.id,
        name: prod.title,
        code: prod.code,
        price: prod.price,
        cost: productCost,
        supplier: prod.supplier,
        stockMain: prod.stockMain || 0,
        stockReception: prod.stockReception || 0,
        recentVelocity: round2(recentVelocity),
        historicalVelocity: round2(histVelocity),
        combinedVelocity: round2(combinedVelocity),
        projectedMonthlySales: Math.ceil(combinedVelocity * 30),
        targetStock: Math.ceil(targetStock),
        suggested: finalSuggestion,
        urgency,
      };
    }).filter((s: any) => s.suggested > 0 || req.query.showAll === 'true');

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
      totalItemsAnalyzed: products.docs.length,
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
        date: new Date(),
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
