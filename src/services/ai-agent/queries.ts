/**
 * Funciones de consulta a MongoDB para el agente de IA
 * Estas funciones son llamadas por el LLM para obtener datos del negocio
 */

import payload from 'payload';

// ==================== VENTAS Y ÓRDENES ====================

/**
 * Obtiene el resumen de ventas en un período
 */
export async function getSalesSummary(params: {
  startDate?: string;
  endDate?: string;
  period?: 'today' | 'week' | 'month' | 'year';
}): Promise<any> {
  const { startDate, endDate, period } = params;
  
  let dateFilter: any = {};
  const now = new Date();
  
  if (period) {
    const start = new Date();
    switch (period) {
      case 'today':
        start.setHours(0, 0, 0, 0);
        break;
      case 'week':
        start.setDate(now.getDate() - 7);
        break;
      case 'month':
        start.setMonth(now.getMonth() - 1);
        break;
      case 'year':
        start.setFullYear(now.getFullYear() - 1);
        break;
    }
    dateFilter = {
      createdAt: {
        greater_than_equal: start.toISOString(),
      },
    };
  } else if (startDate || endDate) {
    dateFilter.createdAt = {};
    if (startDate) dateFilter.createdAt.greater_than_equal = startDate;
    if (endDate) dateFilter.createdAt.less_than_equal = endDate;
  }

  const orders = await payload.find({
    collection: 'ordenes',
    where: dateFilter,
    limit: 10000,
    depth: 1,
  });

  const totalSales = orders.docs.reduce((sum, order) => {
    const total = parseFloat(order.total?.toString() || '0');
    return sum + total;
  }, 0);

  const ordersByStatus: Record<string, number> = {};
  orders.docs.forEach((order: any) => {
    const status = order.status?.name || 'Sin estado';
    ordersByStatus[status] = (ordersByStatus[status] || 0) + 1;
  });

  return {
    totalOrders: orders.totalDocs,
    totalSales: totalSales.toFixed(2),
    averageOrderValue: orders.totalDocs > 0 
      ? (totalSales / orders.totalDocs).toFixed(2) 
      : '0',
    ordersByStatus,
    currency: 'USD',
  };
}

/**
 * Obtiene las órdenes recientes
 */
export async function getRecentOrders(params: {
  limit?: number;
  status?: string;
}): Promise<any> {
  const { limit = 10, status } = params;
  
  const where: any = {};
  if (status) {
    // Buscar el ID del estado por nombre
    const statusDoc = await payload.find({
      collection: 'status-orders',
      where: { name: { contains: status } },
      limit: 1,
    });
    if (statusDoc.docs.length > 0) {
      where.status = { equals: statusDoc.docs[0].id };
    }
  }

  const orders = await payload.find({
    collection: 'ordenes',
    where,
    sort: '-createdAt',
    limit,
    depth: 2,
  });

  return orders.docs.map((order: any) => ({
    number: order.number,
    total: order.total,
    status: order.status?.name || 'Sin estado',
    customer: order.user?.name || 'Cliente desconocido',
    customerEmail: order.user?.email,
    date: order.createdAt,
    productsCount: order.products?.length || 0,
  }));
}

/**
 * Obtiene órdenes pendientes de despacho
 */
export async function getPendingOrders(): Promise<any> {
  // Buscar estados que indiquen pendiente
  const pendingStatuses = await payload.find({
    collection: 'status-orders',
    where: {
      or: [
        { name: { contains: 'pendiente' } },
        { name: { contains: 'procesando' } },
        { name: { contains: 'pago' } },
      ],
    },
    limit: 10,
  });

  const statusIds = pendingStatuses.docs.map((s: any) => s.id);

  if (statusIds.length === 0) {
    return { orders: [], count: 0 };
  }

  const orders = await payload.find({
    collection: 'ordenes',
    where: {
      status: { in: statusIds.join(',') },
    },
    sort: '-createdAt',
    limit: 50,
    depth: 2,
  });

  return {
    count: orders.totalDocs,
    orders: orders.docs.map((order: any) => ({
      number: order.number,
      total: order.total,
      status: order.status?.name,
      customer: order.user?.name,
      date: order.createdAt,
    })),
  };
}

// ==================== PRODUCTOS E INVENTARIO ====================

/**
 * Obtiene productos con bajo stock
 */
export async function getLowStockProducts(params: {
  threshold?: number;
}): Promise<any> {
  const threshold = params.threshold || 10;

  const products = await payload.find({
    collection: 'productos',
    where: {
      quantity: { less_than_equal: threshold },
      showInCatalog: { not_equals: false },
    },
    sort: 'quantity',
    limit: 50,
  });

  return {
    count: products.totalDocs,
    products: products.docs.map((p: any) => ({
      title: p.title,
      sku: p.sku,
      code: p.code,
      quantity: p.quantity,
      price: p.price,
    })),
  };
}

/**
 * Obtiene los productos más vendidos
 */
export async function getTopSellingProducts(params: {
  limit?: number;
  period?: 'week' | 'month' | 'year';
}): Promise<any> {
  const { limit = 10, period = 'month' } = params;
  
  const now = new Date();
  const start = new Date();
  
  switch (period) {
    case 'week':
      start.setDate(now.getDate() - 7);
      break;
    case 'month':
      start.setMonth(now.getMonth() - 1);
      break;
    case 'year':
      start.setFullYear(now.getFullYear() - 1);
      break;
  }

  const orders = await payload.find({
    collection: 'ordenes',
    where: {
      createdAt: { greater_than_equal: start.toISOString() },
    },
    limit: 10000,
    depth: 2,
  });

  // Contar ventas por producto
  const productSales: Record<string, { title: string; quantity: number; revenue: number }> = {};
  
  orders.docs.forEach((order: any) => {
    order.products?.forEach((item: any) => {
      const products = Array.isArray(item.product) ? item.product : [item.product];
      products.forEach((product: any) => {
        if (product && product.id) {
          const id = product.id;
          const qty = parseInt(item.quantity) || 1;
          const price = parseFloat(item.price) || 0;
          
          if (!productSales[id]) {
            productSales[id] = {
              title: product.title || 'Producto desconocido',
              quantity: 0,
              revenue: 0,
            };
          }
          productSales[id].quantity += qty;
          productSales[id].revenue += price * qty;
        }
      });
    });
  });

  // Ordenar por cantidad vendida
  const sorted = Object.entries(productSales)
    .sort((a, b) => b[1].quantity - a[1].quantity)
    .slice(0, limit);

  return sorted.map(([id, data], index) => ({
    rank: index + 1,
    title: data.title,
    unitsSold: data.quantity,
    revenue: data.revenue.toFixed(2),
  }));
}

/**
 * Busca productos por nombre, SKU o código
 */
export async function searchProducts(params: {
  query: string;
  limit?: number;
}): Promise<any> {
  const { query, limit = 20 } = params;

  const products = await payload.find({
    collection: 'productos',
    where: {
      or: [
        { title: { contains: query } },
        { sku: { contains: query } },
        { code: { contains: query } },
      ],
    },
    limit,
  });

  return products.docs.map((p: any) => ({
    title: p.title,
    sku: p.sku,
    code: p.code,
    price: p.price,
    salePrice: p.sale_price,
    quantity: p.quantity,
    category: p.categories?.[0]?.name || 'Sin categoría',
  }));
}

/**
 * Obtiene el inventario total valorizado
 */
export async function getInventoryValue(): Promise<any> {
  const products = await payload.find({
    collection: 'productos',
    where: {
      showInCatalog: { not_equals: false },
    },
    limit: 10000,
  });

  let totalValue = 0;
  let totalUnits = 0;
  let productCount = 0;

  products.docs.forEach((p: any) => {
    const qty = p.quantity || 0;
    const price = p.price || 0;
    totalValue += qty * price;
    totalUnits += qty;
    productCount++;
  });

  return {
    totalProducts: productCount,
    totalUnits,
    totalValue: totalValue.toFixed(2),
    currency: 'USD',
  };
}

// ==================== CLIENTES ====================

/**
 * Obtiene estadísticas de clientes
 */
export async function getCustomerStats(): Promise<any> {
  const users = await payload.find({
    collection: 'users',
    limit: 10000,
  });

  const orders = await payload.find({
    collection: 'ordenes',
    limit: 10000,
    depth: 1,
  });

  // Contar órdenes por cliente
  const customerOrders: Record<string, { name: string; email: string; orders: number; total: number }> = {};
  
  orders.docs.forEach((order: any) => {
    const userId = order.user?.id || order.user;
    if (userId) {
      if (!customerOrders[userId]) {
        customerOrders[userId] = {
          name: order.user?.name || 'Desconocido',
          email: order.user?.email || '',
          orders: 0,
          total: 0,
        };
      }
      customerOrders[userId].orders++;
      customerOrders[userId].total += parseFloat(order.total || '0');
    }
  });

  const customersWithOrders = Object.keys(customerOrders).length;
  const totalCustomers = users.totalDocs;

  return {
    totalCustomers,
    customersWithOrders,
    conversionRate: totalCustomers > 0 
      ? ((customersWithOrders / totalCustomers) * 100).toFixed(1) + '%'
      : '0%',
  };
}

/**
 * Obtiene los mejores clientes
 */
export async function getTopCustomers(params: {
  limit?: number;
  sortBy?: 'orders' | 'total';
}): Promise<any> {
  const { limit = 10, sortBy = 'total' } = params;

  const orders = await payload.find({
    collection: 'ordenes',
    limit: 10000,
    depth: 1,
  });

  const customerData: Record<string, { 
    name: string; 
    email: string; 
    phone: string;
    orders: number; 
    total: number;
    lastOrder: string;
  }> = {};
  
  orders.docs.forEach((order: any) => {
    const userId = order.user?.id || order.user;
    if (userId) {
      if (!customerData[userId]) {
        customerData[userId] = {
          name: order.user?.name || 'Desconocido',
          email: order.user?.email || '',
          phone: order.user?.phone || '',
          orders: 0,
          total: 0,
          lastOrder: order.createdAt,
        };
      }
      customerData[userId].orders++;
      customerData[userId].total += parseFloat(order.total || '0');
      if (order.createdAt > customerData[userId].lastOrder) {
        customerData[userId].lastOrder = order.createdAt;
      }
    }
  });

  const sorted = Object.values(customerData)
    .sort((a, b) => sortBy === 'orders' ? b.orders - a.orders : b.total - a.total)
    .slice(0, limit);

  return sorted.map((customer, index) => ({
    rank: index + 1,
    name: customer.name,
    email: customer.email,
    phone: customer.phone,
    totalOrders: customer.orders,
    totalSpent: customer.total.toFixed(2),
    lastOrder: customer.lastOrder,
  }));
}

/**
 * Busca información de un cliente específico
 */
export async function getCustomerInfo(params: {
  email?: string;
  name?: string;
  phone?: string;
}): Promise<any> {
  const { email, name, phone } = params;
  
  const where: any = { or: [] };
  if (email) where.or.push({ email: { contains: email } });
  if (name) where.or.push({ name: { contains: name } });
  if (phone) where.or.push({ phone: { contains: phone } });

  if (where.or.length === 0) {
    return { error: 'Debes proporcionar email, nombre o teléfono para buscar' };
  }

  const users = await payload.find({
    collection: 'users',
    where,
    limit: 5,
  });

  if (users.docs.length === 0) {
    return { message: 'No se encontraron clientes con esos criterios' };
  }

  // Para cada cliente, obtener sus órdenes
  const results = await Promise.all(users.docs.map(async (user: any) => {
    const orders = await payload.find({
      collection: 'ordenes',
      where: { user: { equals: user.id } },
      sort: '-createdAt',
      limit: 10,
      depth: 1,
    });

    const totalSpent = orders.docs.reduce((sum, o: any) => sum + parseFloat(o.total || '0'), 0);

    return {
      name: user.name,
      email: user.email,
      phone: user.phone,
      totalOrders: orders.totalDocs,
      totalSpent: totalSpent.toFixed(2),
      recentOrders: orders.docs.slice(0, 5).map((o: any) => ({
        number: o.number,
        total: o.total,
        status: o.status?.name,
        date: o.createdAt,
      })),
    };
  }));

  return results;
}

// ==================== CATEGORÍAS ====================

/**
 * Obtiene ventas por categoría
 */
export async function getSalesByCategory(params: {
  period?: 'week' | 'month' | 'year';
}): Promise<any> {
  const { period = 'month' } = params;
  
  const now = new Date();
  const start = new Date();
  
  switch (period) {
    case 'week':
      start.setDate(now.getDate() - 7);
      break;
    case 'month':
      start.setMonth(now.getMonth() - 1);
      break;
    case 'year':
      start.setFullYear(now.getFullYear() - 1);
      break;
  }

  // Obtener todas las categorías
  const categories = await payload.find({
    collection: 'categorias',
    limit: 100,
  });

  const categoryMap: Record<string, string> = {};
  categories.docs.forEach((cat: any) => {
    categoryMap[cat.id] = cat.name;
  });

  // Obtener órdenes del período
  const orders = await payload.find({
    collection: 'ordenes',
    where: {
      createdAt: { greater_than_equal: start.toISOString() },
    },
    limit: 10000,
    depth: 3,
  });

  // Calcular ventas por categoría
  const salesByCategory: Record<string, { units: number; revenue: number }> = {};

  orders.docs.forEach((order: any) => {
    order.products?.forEach((item: any) => {
      const products = Array.isArray(item.product) ? item.product : [item.product];
      products.forEach((product: any) => {
        if (product?.categories) {
          const cats = Array.isArray(product.categories) ? product.categories : [product.categories];
          cats.forEach((cat: any) => {
            const catId = cat?.id || cat;
            const catName = categoryMap[catId] || 'Sin categoría';
            
            if (!salesByCategory[catName]) {
              salesByCategory[catName] = { units: 0, revenue: 0 };
            }
            const qty = parseInt(item.quantity) || 1;
            const price = parseFloat(item.price) || 0;
            salesByCategory[catName].units += qty;
            salesByCategory[catName].revenue += price * qty;
          });
        }
      });
    });
  });

  return Object.entries(salesByCategory)
    .map(([category, data]) => ({
      category,
      unitsSold: data.units,
      revenue: data.revenue.toFixed(2),
    }))
    .sort((a, b) => parseFloat(b.revenue) - parseFloat(a.revenue));
}

// ==================== TASA DE CAMBIO ====================

/**
 * Obtiene la tasa de cambio actual
 */
export async function getExchangeRate(): Promise<any> {
  const exchange = await payload.find({
    collection: 'exchange',
    sort: '-createdAt',
    limit: 1,
  });

  if (exchange.docs.length === 0) {
    return { message: 'No hay tasa de cambio configurada' };
  }

  const rate = exchange.docs[0];
  return {
    rate: rate.price,
    currency: 'VES por USD',
    updatedAt: rate.updatedAt || rate.createdAt,
  };
}

// ==================== RESUMEN GENERAL ====================

/**
 * Obtiene un resumen general del negocio
 */
export async function getBusinessSummary(): Promise<any> {
  const [sales, inventory, customers, exchange, pending] = await Promise.all([
    getSalesSummary({ period: 'month' }),
    getInventoryValue(),
    getCustomerStats(),
    getExchangeRate(),
    getPendingOrders(),
  ]);

  return {
    salesThisMonth: sales,
    inventory,
    customers,
    exchangeRate: exchange,
    pendingOrders: pending.count,
  };
}

// Importar funciones extendidas individualmente
import {
  getOrders,
  getOrderById,
  getOrdersByDateRange,
  getProducts,
  getProductById,
  getProductsByCategory,
  getProductsByStock,
  getCategories,
  getCategoryById,
  getUsers,
  getUserById,
  getRevenue,
  getRevenueByPeriod,
  getTotalSales,
  getBestSellers,
  getProductPerformance,
  getCustomerOrders,
  getCustomerLifetimeValue,
  getNewCustomers,
  getRepeatCustomers,
  getCustomerPurchaseHistory,
  getSalesByDateRange,
  getSalesByMonth,
  getSalesByDay,
  getSalesByWeek,
  getTrends,
  comparePeriods,
  getCategoryPerformance,
  compareCategories,
  getProfit,
  getTotalTaxes,
  getRevenueBreakdown,
  getProfitMargin,
  searchOrders,
  searchCustomers,
  searchCategories,
  getOrderDetails,
  getCustomerDashboard,
  getProductDashboard,
  getBusinessOverview,
  getKPIs,
  getSalesDistribution,
  getOrderFrequency,
  getAverageItemsPerOrder,
  getConversionRate,
  getCustomerRetention,
} from './queries-extended';

// Importar funciones adicionales
import {
  countProducts,
  countProductsByCategory,
  countProductsByStockLevel,
  countProductsByRubro,
  countProductsOnSale,
  countFeaturedProducts,
  getCustomerPurchasedProducts,
  getCustomerTopProducts,
  getCustomerProductsByCategory,
  getCustomerProductsByRubro,
  getProductStatistics,
  getProductsByPriceRange,
  getProductsOnSale,
  getFeaturedProducts,
  getOutOfStockProducts,
  getProductsByRubro,
  getCustomerDetailedStats,
  getCustomersWithoutOrders,
  getInactiveCustomers,
  countOrdersByStatus,
  getOrdersByAmountRange,
  getAverageOrdersPerPeriod,
} from './queries-additional';

// Exportar mapa de funciones para el agente (combinando existentes y extendidas)
export const queryFunctions: Record<string, Function> = {
  // Funciones originales
  getSalesSummary,
  getRecentOrders,
  getPendingOrders,
  getLowStockProducts,
  getTopSellingProducts,
  searchProducts,
  getInventoryValue,
  getCustomerStats,
  getTopCustomers,
  getCustomerInfo,
  getSalesByCategory,
  getExchangeRate,
  getBusinessSummary,
  
  // Funciones extendidas (todas las nuevas)
  getOrders,
  getOrderById,
  getOrdersByDateRange,
  getProducts,
  getProductById,
  getProductsByCategory,
  getProductsByStock,
  getCategories,
  getCategoryById,
  getUsers,
  getUserById,
  getRevenue,
  getRevenueByPeriod,
  getTotalSales,
  getBestSellers,
  getProductPerformance,
  getCustomerOrders,
  getCustomerLifetimeValue,
  getNewCustomers,
  getRepeatCustomers,
  getCustomerPurchaseHistory,
  getSalesByDateRange,
  getSalesByMonth,
  getSalesByDay,
  getSalesByWeek,
  getTrends,
  comparePeriods,
  getCategoryPerformance,
  compareCategories,
  getProfit,
  getTotalTaxes,
  getRevenueBreakdown,
  getProfitMargin,
  searchOrders,
  searchCustomers,
  searchCategories,
  getOrderDetails,
  getCustomerDashboard,
  getProductDashboard,
  getBusinessOverview,
  getKPIs,
  getSalesDistribution,
  getOrderFrequency,
  getAverageItemsPerOrder,
  getConversionRate,
  getCustomerRetention,
  
  // Funciones adicionales (conteo y análisis detallado)
  countProducts,
  countProductsByCategory,
  countProductsByStockLevel,
  countProductsByRubro,
  countProductsOnSale,
  countFeaturedProducts,
  getCustomerPurchasedProducts,
  getCustomerTopProducts,
  getCustomerProductsByCategory,
  getCustomerProductsByRubro,
  getProductStatistics,
  getProductsByPriceRange,
  getProductsOnSale,
  getFeaturedProducts,
  getOutOfStockProducts,
  getProductsByRubro,
  getCustomerDetailedStats,
  getCustomersWithoutOrders,
  getInactiveCustomers,
  countOrdersByStatus,
  getOrdersByAmountRange,
  getAverageOrdersPerPeriod,
};

