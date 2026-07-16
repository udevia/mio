import express from 'express';
import payload from 'payload';

const router = express.Router();

const round2 = (num: number) => Math.round(num * 100) / 100;

/**
 * Obtiene el monto total en Bolívares de una orden de forma robusta.
 * Prioriza el campo totalBs guardado en la base de datos para exactitud histórica.
 * Si no existe (órdenes viejas), recalcula limpiando comas y redondeando a 2 decimales.
 */
const getOrderVES = (order: any) => {
  // 1. Usar el valor persistido si existe (Máxima exactitud)
  if (order.totalBs !== undefined && order.totalBs !== null) {
    return Number(order.totalBs);
  }

  // 2. Fallback corregido para órdenes históricas
  const totalUsd = typeof order.total === 'number' ? order.total : parseFloat(order.total || '0');
  let rate = 1;

  const candidates = [
    order.exchangeRate,
    order.exchange?.rate,
    order.exchange?.value,
    order.exchange?.amount,
    order.exchange?.price
  ];

  for (const cand of candidates) {
    if (cand === undefined || cand === null) continue;
    // Limpiar comas de posibles strings antes de parsear
    const strCand = String(cand).replace(',', '.');
    const numC = parseFloat(strCand);
    if (numC && !isNaN(numC)) {
      rate = numC;
      break;
    }
  }

  return round2(totalUsd * rate);
};

// GET /api/reports/dashboard
router.get('/dashboard', async (req: any, res) => {
  try {
    // 1. Authenticate user
    const user = req.user;
    if (!user || (user.collection !== 'supervisores' && user.collection !== 'admins')) {
      return res.status(403).json({ error: 'Acceso denegado' });
    }

    // 2. Dates
    let { startDate, endDate } = req.query;
    let start = new Date();
    start.setHours(0, 0, 0, 0);
    let end = new Date();
    end.setHours(23, 59, 59, 999);

    if (startDate) start = new Date(startDate as string);
    if (endDate) end = new Date(endDate as string);

    // 3. Status Filter Query
    const ordersRes = await payload.find({
      collection: 'ordenes',
      where: {
        and: [
          { createdAt: { greater_than_equal: start.toISOString() } },
          { createdAt: { less_than_equal: end.toISOString() } }
        ]
      },
      limit: 10000,
      depth: 1
    });

    const rawOrders = ordersRes.docs as any[];
    const orders = rawOrders.filter(o => {
      let sn = '';
      if (typeof o.status === 'string') sn = o.status.toLowerCase();
      else if (o.status?.name) sn = o.status.name.toLowerCase();
      return !(sn.includes('anulad') || sn.includes('alunad') || sn.includes('cancelad'));
    });

    let totalVentasUsd = 0;
    let totalVentasBs = 0;
    let totalIncomeUsd = 0;
    let totalIncomeBs = 0;
    let totalChangeUsd = 0;
    let totalChangeBs = 0;

    const clientesSet = new Set();
    const productosMap = new Map();

    for (const order of orders) {
      const totalOrder = typeof order.total === 'number' ? order.total : parseFloat(order.total || '0');
      totalVentasUsd += totalOrder;

      // Usar el helper robusto para Bolívares
      const orderBs = getOrderVES(order);
      totalVentasBs += orderBs;

      // Tasa efectiva de esta orden para prorratear productos
      const effectiveRate = totalOrder > 0 ? orderBs / totalOrder : 0;

      const clientId = order.user?.id || order.invoice?.dni || order.invoice?.email || order.guestInfo?.email || order.id;
      clientesSet.add(clientId);

      const officialRate = parseFloat(String(order.exchangeRate || 1).replace(',', '.')) || 1;
      const isVIP = order.isSpecialExchangeUsed === true && order.specialExchangeRate;
      const effectiveRatePay = isVIP ? Number(order.specialExchangeRate) : officialRate;

      // PROCESAR INGRESOS
      if (order.bankInfo && Array.isArray(order.bankInfo)) {
        order.bankInfo.forEach((p: any) => {
          const amt = Number(p.amount) || 0;
          totalIncomeBs += amt;
          totalIncomeUsd += amt / officialRate;
        });
      }
      if (order.paymentCash && Array.isArray(order.paymentCash)) {
        order.paymentCash.forEach((p: any) => {
          const amt = Number(p.amount) || 0;
          const isUSD = p.currency === 'USD';
          const rateToUse = isUSD ? effectiveRatePay : officialRate;
          totalIncomeBs += isUSD ? (amt * rateToUse) : amt;
          totalIncomeUsd += isUSD ? amt : (amt / officialRate);
        });
      }

      // PROCESAR VUELTOS
      if (order.change && Array.isArray(order.change)) {
        order.change.forEach((c: any) => {
          const amt = Number(c.amount) || 0;
          const isUSD = c.currency === 'USD';
          const rateToUse = isUSD ? effectiveRatePay : officialRate;
          totalChangeBs += isUSD ? (amt * rateToUse) : amt;
          totalChangeUsd += isUSD ? amt : (amt / officialRate);
        });
      }

      if (order.products && Array.isArray(order.products)) {
        for (const item of order.products) {
          const qty = Number(item.quantity || 0);
          const price = Number(item.price || 0);

          const prod = Array.isArray(item.product) ? item.product[0] : item.product;
          const taxRate = prod?.tax !== undefined ? Number(prod.tax) : 16;
          const taxTotal = item.taxTotal !== undefined ? Number(item.taxTotal) : (qty * price * (taxRate / 100));

          const itemTotalUsd = (qty * price) + taxTotal;
          const title = prod?.title || 'Producto Sin Nombre';
          const prodId = prod?.id || title;

          const current = productosMap.get(prodId) || {
            id: prodId,
            title,
            cantidad: 0,
            totalUsd: 0,
            totalBs: 0,
            sales: [] // Lista de facturas donde se vendió
          };
          current.cantidad += qty;
          current.totalUsd += itemTotalUsd;
          current.totalBs += round2(itemTotalUsd * effectiveRate);

          // Registramos la factura específica para este producto
          current.sales.push({
            orderId: order.id,
            orderNumber: order.number,
            fecha: order.createdAt,
            cliente: order.user?.name || order.invoice?.name || order.guestInfo?.name || 'Cliente',
            cantidad: qty,
            precioUnitarioUSD: price,
            totalUSD: itemTotalUsd
          });

          productosMap.set(prodId, current);
        }
      }
    }

    const productosArr = Array.from(productosMap.values()).sort((a: any, b: any) => b.cantidad - a.cantidad);

    const ordenesArr = orders.map((order) => {
      const totalOrder = typeof order.total === 'number' ? order.total : parseFloat(order.total || '0');

      // Extraemos el detalle de los productos para que la UI pueda mostrarlos
      const orderItems = (order.products || []).map((item: any) => {
        const qty = Number(item.quantity || 0);
        const price = Number(item.price || 0);
        const prod = Array.isArray(item.product) ? item.product[0] : item.product;
        return {
          title: prod?.title || 'Producto',
          cantidad: qty,
          precio: price,
          subtotal: qty * price
        };
      });

      return {
        id: order.id,
        number: order.number,
        createdAt: order.createdAt,
        cliente: order.user?.name || order.invoice?.name || order.guestInfo?.name || 'Cliente',
        vendedor: order.createdBy?.relationTo === 'vendedores' && typeof order.createdBy?.value === 'object' ? order.createdBy.value.name || order.createdBy.value.email : 'N/A',
        status: order.status?.name || 'Sin estado',
        totalUsd: totalOrder,
        totalBs: getOrderVES(order),
        items: orderItems // Agregamos los ítems a la orden
      };
    });

    res.json({
      kpis: {
        ventasUsd: totalVentasUsd,
        ventasBs: totalVentasBs,
        ingresosUsd: totalIncomeUsd,
        ingresosBs: totalIncomeBs,
        vueltosUsd: totalChangeUsd,
        vueltosBs: totalChangeBs,
        clientesTotales: clientesSet.size,
        ordenesTotales: orders.length
      },
      productos: productosArr,
      ordenes: ordenesArr.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    });

  } catch (error) {
    console.error('Error en dashboard:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/reports/kardex
router.get('/kardex', async (req: any, res) => {
  try {
    const user = req.user;
    if (!user || !['supervisores', 'admins'].includes(user.collection)) {
      return res.status(403).json({ error: 'Acceso denegado' });
    }

    const { productId, categoryId, startDate, endDate } = req.query;

    let whereCondition: any = { and: [] };

    if (startDate) {
      whereCondition.and.push({ createdAt: { greater_than_equal: new Date(startDate as string).toISOString() } });
    }
    if (endDate) {
      const end = new Date(endDate as string);
      end.setHours(23, 59, 59, 999);
      whereCondition.and.push({ createdAt: { less_than_equal: end.toISOString() } });
    }

    if (productId) {
      whereCondition.and.push({ product: { equals: productId } });
    }

    if (whereCondition.and.length === 0) {
      delete whereCondition.and;
    }

    const movements = await payload.find({
      collection: 'inventory-movements',
      where: whereCondition,
      limit: 5000,
      depth: 1,
      sort: '-createdAt'
    });

    res.json({
      totalDocs: movements.totalDocs,
      movements: movements.docs,
    });
  } catch (error) {
    console.error('Error generando reporte Kardex:', error);
    res.status(500).json({ error: 'Error generando reporte Kardex' });
  }
});

// GET /api/reports/purchases/:id/print
router.get('/purchases/:id/print', async (req: any, res) => {
  try {
    const user = req.user;
    if (!user || !['supervisores', 'admins'].includes(user.collection)) {
      return res.status(403).send('Acceso denegado');
    }

    const purchaseId = req.params.id;
    const purchase = await payload.findByID({
      collection: 'compras',
      id: purchaseId,
      depth: 2, // Para traer detalle producto y proveedor
    });

    if (!purchase) {
      return res.status(404).send('Compra no encontrada');
    }

    // Generar un HTML sencillo para imprimir
    let itemsHtml = '';
    let totalLines = 0;
    if (purchase.items && Array.isArray(purchase.items)) {
      for (const item of purchase.items) {
        const prod = typeof item.product === 'object' ? item.product.title : item.product;
        itemsHtml += `
          <tr>
            <td style="border: 1px solid #ddd; padding: 8px;">${prod}</td>
            <td style="border: 1px solid #ddd; padding: 8px; text-align: center;">${item.quantity}</td>
            <td style="border: 1px solid #ddd; padding: 8px; text-align: right;">$${item.unitCost}</td>
            <td style="border: 1px solid #ddd; padding: 8px; text-align: right;">$${item.totalLine}</td>
          </tr>
        `;
        totalLines += Number(item.totalLine) || 0;
      }
    }

    const supplierName = typeof purchase.supplier === 'object' ? purchase.supplier?.name : purchase.supplier;
    const supplierDoc = typeof purchase.supplier === 'object' ? purchase.supplier?.docNumber : '';

    const html = `
      <!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="UTF-8">
        <title>Recibo de Compra - ${purchase.invoiceNumber}</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 20px; max-width: 800px; margin: auto; }
          .header { text-align: center; border-bottom: 2px solid #000; padding-bottom: 10px; margin-bottom: 20px; }
          .details { margin-bottom: 20px; display: flex; justify-content: space-between; }
          .details div { width: 48%; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
          th { background-color: #f4f4f4; border: 1px solid #ddd; padding: 10px; text-align: left; }
          .totals { text-align: right; font-size: 1.2em; font-weight: bold; }
          @media print {
            body { padding: 0; }
            button { display: none; }
          }
        </style>
      </head>
      <body>
        <div class="header">
          <h2>Recibo / Detalles de Compra a Proveedor</h2>
          <p>Documento Interno - Auditoría de Inventario (Kardex)</p>
        </div>
        
        <div class="details">
          <div>
            <p><strong>Factura Nro:</strong> ${purchase.invoiceNumber}</p>
            <p><strong>Fecha de Compra:</strong> ${new Date(purchase.date).toLocaleDateString()}</p>
            <p><strong>Estado:</strong> ${purchase.status === 'completed' ? 'Completada (Kardex Afectado)' : 'Borrador'}</p>
          </div>
          <div>
            <p><strong>Proveedor:</strong> ${supplierName}</p>
            <p><strong>RIF/ID:</strong> ${supplierDoc}</p>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th>Producto</th>
              <th style="text-align: center;">Cantidad</th>
              <th style="text-align: right;">Costo Unit.</th>
              <th style="text-align: right;">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            ${itemsHtml}
          </tbody>
        </table>

        <div class="totals">
          <p>Total de la Compra: $${purchase.totalAmount || totalLines}</p>
        </div>

        <div style="margin-top: 50px; text-align: center;">
          <button onclick="window.print()" style="padding: 10px 20px; font-size: 16px; cursor: pointer;">Imprimir Reporte</button>
        </div>
      </body>
      </html>
    `;

    res.send(html);
  } catch (error) {
    console.error('Error generando recibo de compra:', error);
    res.status(500).send('Error generando recibo de compra');
  }
});

// GET /api/reports/price-list (v13/v15)
router.get('/price-list', async (req: any, res) => {
  try {
    const user = req.user;
    if (!user || !['supervisores', 'admins'].includes(user.collection)) {
      return res.status(403).json({ error: 'Acceso denegado' });
    }

    const products = await payload.find({
      collection: 'productos',
      limit: 10000,
      depth: 1,
      sort: 'title'
    });

    const list = products.docs.map((p: any) => ({
      id: p.id,
      title: p.title,
      code: p.internalCode || 'N/A',
      category: p.category?.title || 'Sin categoría',
      price: Number(p.price || 0),
      currency: 'USD'
    }));

    res.json(list);
  } catch (error) {
    console.error('Error en price-list:', error);
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/reports/inventory-valuation (v13 - OCULTO TEMPORALMENTE EN UI)
router.get('/inventory-valuation', async (req: any, res) => {
  try {
    const user = req.user;
    if (!user || !['supervisores', 'admins'].includes(user.collection)) {
      return res.status(403).json({ error: 'Acceso denegado' });
    }

    const { categoryId } = req.query;
    let where: any = {};
    if (categoryId) where = { category: { equals: categoryId } };

    const products = await payload.find({
      collection: 'productos',
      where,
      limit: 10000,
      depth: 1
    });

    const valuation = products.docs.map((p: any) => ({
      id: p.id,
      title: p.title,
      code: p.internalCode || 'N/A',
      stock: Number(p.quantity) || 0,
      cost: Number(p.averageCost || p.lastPurchaseCost || 0),
      price: Number(p.price || 0),
      category: p.category?.title || 'Sin categoría',
      totalCost: (Number(p.quantity) || 0) * (Number(p.averageCost || p.lastPurchaseCost || 0)),
      totalPrice: (Number(p.quantity) || 0) * (Number(p.price || 0))
    }));

    res.json(valuation);
  } catch (error) {
    console.error('Error en valuación:', error);
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/reports/sales-by-client (v13)
router.get('/sales-by-client', async (req: any, res) => {
  try {
    const user = req.user;
    if (!user || !['supervisores', 'admins'].includes(user.collection)) {
      return res.status(403).json({ error: 'Acceso denegado' });
    }

    const { startDate, endDate, clientId } = req.query;
    const start = startDate ? new Date(startDate as string) : new Date(0);
    const end = endDate ? new Date(endDate as string) : new Date();
    end.setHours(23, 59, 59, 999);

    const where: any = {
      and: [
        { createdAt: { greater_than_equal: start.toISOString() } },
        { createdAt: { less_than_equal: end.toISOString() } }
      ]
    };

    if (clientId) {
      where.and.push({ user: { equals: clientId } });
    }

    const ordersRes = await payload.find({
      collection: 'ordenes',
      where,
      limit: 10000,
      depth: 1
    });

    const clientStats: any = {};

    ordersRes.docs.forEach((o: any) => {
      // Ignorar anuladas
      let sn = '';
      if (typeof o.status === 'string') sn = o.status.toLowerCase();
      else if (o.status?.name) sn = o.status.name.toLowerCase();
      if (sn.includes('anulad') || sn.includes('cancelad')) return;

      const clientName = o.user?.name || o.invoice?.name || o.guestInfo?.name || 'Cliente Genérico';
      const clientId = o.user?.id || o.invoice?.dni || 'anon';

      if (!clientStats[clientId]) {
        clientStats[clientId] = { name: clientName, totalUsd: 0, orderCount: 0, items: 0 };
      }

      const total = typeof o.total === 'number' ? o.total : parseFloat(o.total || '0');
      clientStats[clientId].totalUsd += total;
      clientStats[clientId].orderCount += 1;
      clientStats[clientId].items += (o.products?.length || 0);
    });

    res.json(Object.values(clientStats).sort((a: any, b: any) => b.totalUsd - a.totalUsd));
  } catch (error) {
    console.error('Error en sales-by-client:', error);
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/reports/sales-by-product (v13)
router.get('/sales-by-product', async (req: any, res) => {
  try {
    const user = req.user;
    if (!user || !['supervisores', 'admins'].includes(user.collection)) {
      return res.status(403).json({ error: 'Acceso denegado' });
    }

    const { startDate, endDate, productId } = req.query;
    const start = startDate ? new Date(startDate as string) : new Date(0);
    const end = endDate ? new Date(endDate as string) : new Date();
    end.setHours(23, 59, 59, 999);

    const where: any = {
      and: [
        { createdAt: { greater_than_equal: start.toISOString() } },
        { createdAt: { less_than_equal: end.toISOString() } }
      ]
    };

    const ordersRes = await payload.find({
      collection: 'ordenes',
      where,
      limit: 10000,
      depth: 1
    });

    const productStats: any = {};

    ordersRes.docs.forEach((o: any) => {
      // Ignorar anuladas
      let sn = '';
      if (typeof o.status === 'string') sn = o.status.toLowerCase();
      else if (o.status?.name) sn = o.status.name.toLowerCase();
      if (sn.includes('anulad') || sn.includes('cancelad')) return;

      if (o.products && Array.isArray(o.products)) {
        o.products.forEach((item: any) => {
          const prod = Array.isArray(item.product) ? item.product[0] : item.product;
          const prodId = prod?.id || 'unknown';

          if (productId && prodId !== productId) return; // Filtro por producto

          const prodTitle = prod?.title || 'Producto desconocido';
          const qty = Number(item.quantity) || 0;
          const price = Number(item.price) || 0;

          if (!productStats[prodId]) {
            productStats[prodId] = { title: prodTitle, quantity: 0, totalUsd: 0, orderCount: 0 };
          }
          productStats[prodId].quantity += qty;
          productStats[prodId].totalUsd += (qty * price);
          productStats[prodId].orderCount += 1;
        });
      }
    });

    res.json(Object.values(productStats).sort((a: any, b: any) => b.quantity - a.quantity));
  } catch (error) {
    console.error('Error en sales-by-product:', error);
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/reports/purchases-summary (v13)
router.get('/purchases-summary', async (req: any, res) => {
  try {
    const user = req.user;
    if (!user || !['supervisores', 'admins'].includes(user.collection)) {
      return res.status(403).json({ error: 'Acceso denegado' });
    }

    const { startDate, endDate, supplierId } = req.query;
    const start = startDate ? new Date(startDate as string) : new Date(0);
    const end = endDate ? new Date(endDate as string) : new Date();
    end.setHours(23, 59, 59, 999);

    const where: any = {
      and: [
        { date: { greater_than_equal: start.toISOString() } },
        { date: { less_than_equal: end.toISOString() } }
      ]
    };

    if (supplierId) {
      where.and.push({ supplier: { equals: supplierId } });
    }

    const purchases = await payload.find({
      collection: 'compras',
      where,
      limit: 10000,
      depth: 1
    });

    const summary = purchases.docs.map((p: any) => ({
      id: p.id,
      invoice: p.invoiceNumber,
      supplier: p.supplier?.name || 'Prov. Desconocido',
      date: p.date,
      total: p.totalAmount,
      status: p.status
    }));

    res.json(summary);
  } catch (error) {
    console.error('Error en purchases-summary:', error);
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/reports/inventory-excel
// Genera un CSV general con código, descripción, existencia y precio
router.get('/inventory-excel', async (req: any, res) => {
  try {
    const user = req.user;
    if (!user || (user.collection !== 'supervisores' && user.collection !== 'admins')) {
      return res.status(403).json({ error: 'Acceso denegado' });
    }

    const { docs } = await payload.find({
      collection: 'productos',
      where: {
        isService: { not_equals: true } // Opcional: ocultamos servicios
      },
      limit: 10000,
      depth: 0,
    });

    // Construir el archivo CSV
    // Usamos punto y coma (;) para separadores, ya que en Excel (español) funciona mejor por defecto
    const csvRows = [
      ['Codigo Interno', 'SKU', 'Descripcion', 'Inventario Fisico', 'Precio USD', 'Maneja Decimales']
    ];

    docs.forEach((prod: any) => {
      // Limpiamos comillas dobles en la descripción o título para no dañar el CSV
      const safeTitle = (prod.title || '').replace(/"/g, '""');

      csvRows.push([
        prod.code || '',
        prod.sku || '',
        `"${safeTitle}"`, // Encapsulamos en comillas por si tiene tabuladores o puntos/comas
        prod.quantity || 0,
        prod.price || 0,
        prod.allowDecimals ? 'SI' : 'NO'
      ]);
    });

    const csvContent = csvRows.map(e => e.join(';')).join('\n'); // Separado por ; y saltos de línea

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="Reporte_Inventario_General.csv"');

    // Agregamos el BOM de UTF-8 para que Excel detecte acentos, ñ, etc. automáticamente
    res.status(200).send('\uFEFF' + csvContent);

  } catch (error) {
    console.error('Error generando reporte de excel/csv:', error);
    res.status(500).json({ error: 'Error interno generando CSV' });
  }
});

// GET /api/reports/bank-payments
router.get('/bank-payments', async (req: any, res) => {
  try {
    const user = req.user;
    if (!user || (!['supervisores', 'admins'].includes(user.collection))) {
      return res.status(403).json({ error: 'Acceso denegado' });
    }

    const { startDate, endDate } = req.query;
    let start = new Date();
    start.setHours(0, 0, 0, 0);
    let end = new Date();
    end.setHours(23, 59, 59, 999);

    if (startDate) start = new Date(startDate as string);
    if (endDate) end = new Date(endDate as string);

    const where: any = {
      and: [
        { createdAt: { greater_than_equal: start.toISOString() } },
        { createdAt: { less_than_equal: end.toISOString() } }
      ]
    };

    // Obtener tasas actuales del sistema para el encabezado
    const activeExchange = await payload.find({
      collection: 'exchange',
      where: { is_active: { equals: true } },
      limit: 1
    });
    const currentRates = (activeExchange.docs[0] as any) || {};

    const ordersRes = await payload.find({
      collection: 'ordenes',
      where,
      limit: 10000,
      depth: 2
    });

    const bankPayments: any[] = [];
    const summaryMap: Record<string, any> = {};

    const addToSummary = (method: string, amountBs: number, amountUsd: number) => {
      if (!summaryMap[method]) {
        summaryMap[method] = { method, incomeBs: 0, changeBs: 0, netBs: 0, incomeUsd: 0, changeUsd: 0, netUsd: 0 };
      }
      if (amountBs > 0) {
        summaryMap[method].incomeBs += amountBs;
        summaryMap[method].incomeUsd += amountUsd;
      } else {
        summaryMap[method].changeBs += Math.abs(amountBs);
        summaryMap[method].changeUsd += Math.abs(amountUsd);
      }
      summaryMap[method].netBs += amountBs;
      summaryMap[method].netUsd += amountUsd;
    };

    ordersRes.docs.forEach((o: any) => {
      // Ignorar anuladas
      let sn = '';
      if (typeof o.status === 'string') sn = o.status.toLowerCase();
      else if (o.status?.name) sn = o.status.name.toLowerCase();
      if (sn.includes('anulad') || sn.includes('cancelad')) return;

      // TASA: Priorizar tasa histórica especial si el modo VIP fue usado
      const rateStr = String(o.exchangeRate || 1).replace(',', '.');
      const officialRate = parseFloat(rateStr) || 1;
      const isVIP = o.isSpecialExchangeUsed === true && o.specialExchangeRate;
      const effectiveRate = isVIP ? Number(o.specialExchangeRate) : officialRate;

      const orderTotalBs = getOrderVES(o);
      const clientName = o.user?.name || o.invoice?.name || o.guestInfo?.name || 'Cliente';

      // 1. Pagos Bancarios
      if (o.bankInfo && Array.isArray(o.bankInfo)) {
        o.bankInfo.forEach((p: any) => {
          // Extraer nombre de pasarela robusto
          const bankGatewayName = p.paymentGateway?.name
            || (typeof p.paymentGateway === 'string' ? `ID: ${p.paymentGateway}` : 'Transferencia');

          const amtBs = Number(p.amount) || 0;
          const amtUsd = amtBs / officialRate;

          bankPayments.push({
            orderId: o.id,
            orderNumber: o.number,
            orderTotalBs: orderTotalBs,
            date: o.createdAt,
            client: clientName,
            method: bankGatewayName,
            transmitter: p.transmitter,
            transaction: p.transaction,
            amountBs: amtBs,
            rate: officialRate,
            amountUsd: amtUsd,
            receipt: p.receipt || null
          });
          addToSummary(bankGatewayName, amtBs, amtUsd);
        });
      }

      // 2. Pagos en Efectivo (Aquí es donde la Tasa Especial (VIP) es crítica)
      if (o.paymentCash && Array.isArray(o.paymentCash)) {
        o.paymentCash.forEach((p: any) => {
          const isUSD = p.currency === 'USD';
          const amt = Number(p.amount) || 0;

          // Usar la tasa efectiva (VIP u Oficial) si es USD
          const currentItemRate = isUSD ? effectiveRate : officialRate;

          // Extraer nombre de pasarela robusto para efectivo
          const itemGatewayName = p.paymentGateway?.name
            || (typeof p.paymentGateway === 'string' ? `ID: ${p.paymentGateway}` : `Efectivo ${p.currency}`);

          const amtBs = isUSD ? (amt * currentItemRate) : amt;
          const amtUsd = isUSD ? amt : (amt / officialRate);

          bankPayments.push({
            orderId: o.id,
            orderNumber: o.number,
            orderTotalBs: orderTotalBs,
            date: o.createdAt,
            client: clientName,
            method: itemGatewayName,
            transmitter: `Efectivo ${p.currency}${isVIP && isUSD ? ' (VIP)' : ''}`,
            transaction: 'N/A',
            amountBs: amtBs,
            rate: currentItemRate,
            amountUsd: amtUsd,
            receipt: null
          });
          addToSummary(itemGatewayName, amtBs, amtUsd);
        });
      }

      // 3. Vueltos (JSON)
      if (o.change && Array.isArray(o.change)) {
        o.change.forEach((c: any) => {
          const isUSD = c.currency === 'USD';
          const amt = Number(c.amount) || 0;
          const currentItemRate = isUSD ? effectiveRate : officialRate;
          const itemGatewayName = c.paymentGateway?.name
            || (typeof c.paymentGateway === 'string' ? `ID: ${c.paymentGateway}` : `Efectivo ${c.currency}`);

          const amtBs = isUSD ? -(amt * currentItemRate) : -amt;
          const amtUsd = isUSD ? -amt : -(amt / officialRate);

          bankPayments.push({
            orderId: o.id,
            orderNumber: o.number,
            orderTotalBs: orderTotalBs,
            date: o.createdAt,
            client: clientName,
            method: itemGatewayName,
            transmitter: `Vuelto ${c.currency}`,
            transaction: 'N/A',
            amountBs: amtBs,
            rate: currentItemRate,
            amountUsd: amtUsd,
            type: 'Vuelto',
            receipt: null
          });
          addToSummary(itemGatewayName, amtBs, amtUsd);
        });
      }
    });

    res.json({
      data: bankPayments.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
      summary: Object.values(summaryMap),
      sysRates: {
        official: currentRates.price || 0,
        special: currentRates.specialPrice || 0
      }
    });
  } catch (error) {
    console.error('Error en bank-payments:', error);
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/reports/bank-payments-excel
router.get('/bank-payments-excel', async (req: any, res) => {
  try {
    const user = req.user;
    if (!user || (!['supervisores', 'admins'].includes(user.collection))) {
      return res.status(403).json({ error: 'Acceso denegado' });
    }

    const { startDate, endDate } = req.query;
    let start = new Date();
    start.setHours(0, 0, 0, 0);
    let end = new Date();
    end.setHours(23, 59, 59, 999);

    if (startDate) start = new Date(startDate as string);
    if (endDate) end = new Date(endDate as string);

    const where: any = {
      and: [
        { createdAt: { greater_than_equal: start.toISOString() } },
        { createdAt: { less_than_equal: end.toISOString() } }
      ]
    };

    const ordersRes = await payload.find({
      collection: 'ordenes',
      where,
      limit: 10000,
      depth: 2 // AUMENTADO: Para Excel (Fase 45.4)
    });

    const activeExchange = await payload.find({
      collection: 'exchange',
      where: { is_active: { equals: true } },
      limit: 1
    });
    const currentRates = (activeExchange.docs[0] as any) || {};

    const csvRows = [
      [`TASAS DEL SISTEMA - BCV: ${currentRates.price || 0}`, `ESPECIAL: ${currentRates.specialPrice || 0}`],
      [],
      ['Factura Nro', 'Total Factura (Bs)', 'Fecha', 'Cliente', 'Tipo Movimiento', 'Metodo de Pago', 'Banco Emisor', 'Referencia', 'Monto USD', 'Tasa', 'Monto Bs']
    ];

    const summaryMap: Record<string, any> = {};
    const addToSummary = (method: string, amountBs: number, amountUsd: number) => {
      if (!summaryMap[method]) {
        summaryMap[method] = { method, incomeBs: 0, changeBs: 0, netBs: 0, incomeUsd: 0, changeUsd: 0, netUsd: 0 };
      }
      if (amountBs > 0) {
        summaryMap[method].incomeBs += amountBs;
        summaryMap[method].incomeUsd += amountUsd;
      } else {
        summaryMap[method].changeBs += Math.abs(amountBs);
        summaryMap[method].changeUsd += Math.abs(amountUsd);
      }
      summaryMap[method].netBs += amountBs;
      summaryMap[method].netUsd += amountUsd;
    };

    ordersRes.docs.forEach((o: any) => {
      // Ignorar anuladas
      let sn = '';
      if (typeof o.status === 'string') sn = o.status.toLowerCase();
      else if (o.status?.name) sn = o.status.name.toLowerCase();
      if (sn.includes('anulad') || sn.includes('cancelad')) return;

      // TASA: Priorizar tasa histórica especial si el modo VIP fue usado
      const rateStr = String(o.exchangeRate || 1).replace(',', '.');
      const officialRate = parseFloat(rateStr) || 1;
      const isVIP = o.isSpecialExchangeUsed === true && o.specialExchangeRate;
      const effectiveRate = isVIP ? Number(o.specialExchangeRate) : officialRate;

      const orderTotalBs = getOrderVES(o);
      const clientName = (o.user?.name || o.invoice?.name || o.guestInfo?.name || 'Cliente').replace(/"/g, '""');

      // 1. Pagos Bancarios
      if (o.bankInfo && Array.isArray(o.bankInfo)) {
        o.bankInfo.forEach((p: any) => {
          const bankGatewayName = (p.paymentGateway?.name
            || (typeof p.paymentGateway === 'string' ? `ID: ${p.paymentGateway}` : 'Transferencia')).replace(/"/g, '""');

          const amtBs = Number(p.amount) || 0;
          const amtUsd = amtBs / officialRate;

          csvRows.push([
            o.number || '',
            orderTotalBs.toFixed(2),
            new Date(o.createdAt).toLocaleDateString(),
            `"${clientName}"`,
            '"Ingreso"',
            `"${bankGatewayName}"`,
            `"${(p.transmitter || '').replace(/"/g, '""')}"`,
            p.transaction || '',
            amtUsd.toFixed(2),
            officialRate,
            amtBs
          ]);
          addToSummary(bankGatewayName, amtBs, amtUsd);
        });
      }

      // 2. Pagos en Efectivo
      if (o.paymentCash && Array.isArray(o.paymentCash)) {
        o.paymentCash.forEach((p: any) => {
          const isUSD = p.currency === 'USD';
          const amt = Number(p.amount) || 0;
          const currentItemRate = isUSD ? effectiveRate : officialRate;

          const itemGatewayName = (p.paymentGateway?.name
            || (typeof p.paymentGateway === 'string' ? `ID: ${p.paymentGateway}` : `Efectivo ${p.currency}`)).replace(/"/g, '""');

          const amBs = isUSD ? (amt * currentItemRate) : amt;
          const amUsd = isUSD ? amt : (amt / officialRate);

          csvRows.push([
            o.number || '',
            orderTotalBs.toFixed(2),
            new Date(o.createdAt).toLocaleDateString(),
            `"${clientName}"`,
            '"Ingreso"',
            `"${itemGatewayName}"`,
            `"Efectivo ${p.currency}${isVIP && isUSD ? ' (VIP)' : ''}"`,
            'N/A',
            amUsd.toFixed(2),
            currentItemRate,
            amBs.toFixed(2)
          ]);
          addToSummary(itemGatewayName, amBs, amUsd);
        });
      }

      // 3. Vueltos (Excel)
      if (o.change && Array.isArray(o.change)) {
        o.change.forEach((c: any) => {
          const isUSD = c.currency === 'USD';
          const amt = Number(c.amount) || 0;
          const currentItemRate = isUSD ? effectiveRate : officialRate;
          const itemGatewayName = (c.paymentGateway?.name
            || (typeof c.paymentGateway === 'string' ? `ID: ${c.paymentGateway}` : `Efectivo ${c.currency}`)).replace(/"/g, '""');

          const amBs = isUSD ? (amt * currentItemRate) : amt;
          const amUsd = isUSD ? amt : (amt / officialRate);

          csvRows.push([
            o.number || '',
            orderTotalBs.toFixed(2),
            new Date(o.createdAt).toLocaleDateString(),
            `"${clientName}"`,
            '"Vuelto"',
            `"${itemGatewayName}"`,
            `"Vuelto ${c.currency}"`,
            'N/A',
            (-amUsd).toFixed(2),
            currentItemRate,
            (-amBs).toFixed(2)
          ]);
          addToSummary(itemGatewayName, -amBs, -amUsd);
        });
      }
    });

    // AÑADIR RESUMEN AL FINAL DEL EXCEL
    csvRows.push([]);
    csvRows.push(['RESUMEN DE ARQUEO POR MEDIO DE PAGO']);
    csvRows.push(['Metodo', 'Total Ingresos (USD)', 'Total Vueltos (USD)', 'Neto (USD)', 'Total Ingresos (Bs)', 'Total Vueltos (Bs)', 'Neto (Bs)']);

    Object.values(summaryMap).forEach((s: any) => {
      csvRows.push([
        s.method,
        s.incomeUsd.toFixed(2),
        s.changeUsd.toFixed(2),
        s.netUsd.toFixed(2),
        s.incomeBs.toFixed(2),
        s.changeBs.toFixed(2),
        s.netBs.toFixed(2)
      ]);
    });

    const csvContent = csvRows.map(e => e.join(';')).join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="Reporte_Pagos_Bancarios.csv"');
    res.status(200).send('\uFEFF' + csvContent);

  } catch (error) {
    console.error('Error generando reporte de pagos excel:', error);
    res.status(500).json({ error: 'Error interno generando CSV' });
  }
});

// GET /api/reports/invoices-excel
router.get('/invoices-excel', async (req: any, res) => {
  try {
    const user = req.user;
    if (!user || (!['supervisores', 'admins'].includes(user.collection))) {
      return res.status(403).json({ error: 'Acceso denegado' });
    }

    const { startDate, endDate } = req.query;
    let start = new Date();
    start.setHours(0, 0, 0, 0);
    let end = new Date();
    end.setHours(23, 59, 59, 999);

    if (startDate) start = new Date(startDate as string);
    if (endDate) end = new Date(endDate as string);

    const ordersRes = await payload.find({
      collection: 'ordenes',
      where: {
        and: [
          { createdAt: { greater_than_equal: start.toISOString() } },
          { createdAt: { less_than_equal: end.toISOString() } }
        ]
      },
      limit: 10000,
      depth: 1
    });

    const orders = (ordersRes.docs as any[]).filter(o => {
      let sn = '';
      if (typeof o.status === 'string') sn = o.status.toLowerCase();
      else if (o.status?.name) sn = o.status.name.toLowerCase();
      return !(sn.includes('anulad') || sn.includes('alunad') || sn.includes('cancelad'));
    });

    const csvRows = [
      ['Factura Nro', 'Fecha', 'Cliente', 'Vendedor', 'Estado', 'Total USD', 'Total Bs']
    ];

    orders.forEach((o: any) => {
      const clientName = (o.user?.name || o.invoice?.name || o.guestInfo?.name || 'Cliente').replace(/"/g, '""');
      const sellerName = (o.createdBy?.relationTo === 'vendedores' && typeof o.createdBy?.value === 'object' ? o.createdBy.value.name || o.createdBy.value.email : 'N/A').replace(/"/g, '""');
      const statusName = (o.status?.name || 'Sin estado').replace(/"/g, '""');
      const totalUsd = typeof o.total === 'number' ? o.total : parseFloat(o.total || '0');
      const totalBs = getOrderVES(o);

      csvRows.push([
        o.number || o.id,
        new Date(o.createdAt).toLocaleDateString(),
        `"${clientName}"`,
        `"${sellerName}"`,
        `"${statusName}"`,
        totalUsd.toFixed(2),
        totalBs.toFixed(2)
      ]);
    });

    const csvContent = csvRows.map(e => e.join(';')).join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="Reporte_Facturas_Emitidas.csv"');
    res.status(200).send('\uFEFF' + csvContent);
  } catch (error) {
    console.error('Error generando reporte de facturas excel:', error);
    res.status(500).json({ error: 'Error interno generando CSV' });
  }
});

// GET /api/reports/products-sold-excel
router.get('/products-sold-excel', async (req: any, res) => {
  try {
    const user = req.user;
    if (!user || (!['supervisores', 'admins'].includes(user.collection))) {
      return res.status(403).json({ error: 'Acceso denegado' });
    }

    const { startDate, endDate } = req.query;
    let start = new Date();
    start.setHours(0, 0, 0, 0);
    let end = new Date();
    end.setHours(23, 59, 59, 999);

    if (startDate) start = new Date(startDate as string);
    if (endDate) end = new Date(endDate as string);

    const ordersRes = await payload.find({
      collection: 'ordenes',
      where: {
        and: [
          { createdAt: { greater_than_equal: start.toISOString() } },
          { createdAt: { less_than_equal: end.toISOString() } }
        ]
      },
      limit: 10000,
      depth: 1
    });

    const orders = (ordersRes.docs as any[]).filter(o => {
      let sn = '';
      if (typeof o.status === 'string') sn = o.status.toLowerCase();
      else if (o.status?.name) sn = o.status.name.toLowerCase();
      return !(sn.includes('anulad') || sn.includes('alunad') || sn.includes('cancelad'));
    });

    const productosMap = new Map();

    for (const order of orders) {
      const totalOrder = typeof order.total === 'number' ? order.total : parseFloat(order.total || '0');
      const orderBs = getOrderVES(order);
      const effectiveRate = totalOrder > 0 ? orderBs / totalOrder : 0;

      if (order.products && Array.isArray(order.products)) {
        for (const item of order.products) {
          const qty = Number(item.quantity || 0);
          const price = Number(item.price || 0);
          const prod = Array.isArray(item.product) ? item.product[0] : item.product;

          const taxRate = prod?.tax !== undefined ? Number(prod.tax) : 16;
          const taxTotal = item.taxTotal !== undefined ? Number(item.taxTotal) : (qty * price * (taxRate / 100));
          const itemTotalUsd = (qty * price) + taxTotal;

          const title = prod?.title || 'Producto Sin Nombre';
          const prodId = prod?.id || title;
          const code = prod?.internalCode || prod?.code || '';
          const sku = prod?.sku || '';

          const current = productosMap.get(prodId) || {
            title,
            code,
            sku,
            cantidad: 0,
            totalUsd: 0,
            totalBs: 0
          };
          current.cantidad += qty;
          current.totalUsd += itemTotalUsd;
          current.totalBs += (itemTotalUsd * effectiveRate);
          productosMap.set(prodId, current);
        }
      }
    }

    const csvRows = [
      ['Codigo', 'SKU', 'Descripcion', 'Cantidad', 'Precio Unit USD (Prom)', 'Total USD', 'Total Bs']
    ];

    productosMap.forEach((val: any) => {
      const unitPrice = val.cantidad > 0 ? val.totalUsd / val.cantidad : 0;
      csvRows.push([
        `"${(val.code || '').replace(/"/g, '""')}"`,
        `"${(val.sku || '').replace(/"/g, '""')}"`,
        `"${val.title.replace(/"/g, '""')}"`,
        val.cantidad,
        unitPrice.toFixed(2),
        val.totalUsd.toFixed(2),
        val.totalBs.toFixed(2)
      ]);
    });

    const csvContent = csvRows.map(e => e.join(';')).join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="Reporte_Productos_Vendidos.csv"');
    res.status(200).send('\uFEFF' + csvContent);

  } catch (error) {
    console.error('Error generando reporte de productos excel:', error);
    res.status(500).json({ error: 'Error interno generando CSV' });
  }
});

export default router;
