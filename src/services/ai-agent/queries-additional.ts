/**
 * Funciones adicionales de consulta para el agente de IA
 * Funciones complementarias para análisis más detallados
 * TODAS SON SOLO LECTURA - No modifican datos
 */

import payload from 'payload';

// ==================== CONTEO Y ESTADÍSTICAS DE PRODUCTOS ====================

/**
 * Cuenta el total de productos
 */
export async function countProducts(params: {
  filters?: any;
  categoryId?: string;
  minStock?: number;
  maxStock?: number;
  featured?: boolean;
}): Promise<any> {
  const { filters = {}, categoryId, minStock, maxStock, featured } = params;
  
  const where: any = { ...filters };
  
  if (categoryId) {
    where.categories = { contains: categoryId };
  }
  
  if (minStock !== undefined || maxStock !== undefined) {
    where.quantity = {};
    if (minStock !== undefined) where.quantity.greater_than_equal = minStock;
    if (maxStock !== undefined) where.quantity.less_than_equal = maxStock;
  }
  
  if (featured !== undefined) {
    where.featured = { equals: featured };
  }

  const products = await payload.find({
    collection: 'productos',
    where,
    limit: 0, // Solo contar, no obtener datos
  });

  return {
    total: products.totalDocs,
    filters: {
      categoryId,
      minStock,
      maxStock,
      featured,
    },
  };
}

/**
 * Cuenta productos por categoría
 */
export async function countProductsByCategory(): Promise<any> {
  const categories = await payload.find({
    collection: 'categorias',
    limit: 1000,
  });

  const counts = await Promise.all(
    categories.docs.map(async (cat: any) => {
      const products = await payload.find({
        collection: 'productos',
        where: {
          categories: { contains: cat.id },
        },
        limit: 0,
      });
      
      return {
        categoryId: cat.id,
        categoryName: cat.name,
        count: products.totalDocs,
      };
    })
  );

  return {
    totalCategories: categories.totalDocs,
    counts: counts.sort((a, b) => b.count - a.count),
  };
}

/**
 * Cuenta productos por nivel de stock
 */
export async function countProductsByStockLevel(): Promise<any> {
  const allProducts = await payload.find({
    collection: 'productos',
    limit: 10000,
  });

  const levels = {
    outOfStock: 0,      // 0
    lowStock: 0,        // 1-10
    mediumStock: 0,     // 11-50
    highStock: 0,       // 51-100
    veryHighStock: 0,   // >100
  };

  allProducts.docs.forEach((product: any) => {
    const qty = product.quantity || 0;
    if (qty === 0) levels.outOfStock++;
    else if (qty <= 10) levels.lowStock++;
    else if (qty <= 50) levels.mediumStock++;
    else if (qty <= 100) levels.highStock++;
    else levels.veryHighStock++;
  });

  return {
    total: allProducts.totalDocs,
    byLevel: levels,
  };
}

/**
 * Cuenta productos por rubro
 */
export async function countProductsByRubro(): Promise<any> {
  const allProducts = await payload.find({
    collection: 'productos',
    limit: 10000,
  });

  const rubroCounts: Record<string, number> = {};
  
  allProducts.docs.forEach((product: any) => {
    const rubro = product.rubro || 'Sin rubro';
    rubroCounts[rubro] = (rubroCounts[rubro] || 0) + 1;
  });

  return {
    total: allProducts.totalDocs,
    byRubro: Object.entries(rubroCounts)
      .map(([rubro, count]) => ({ rubro, count }))
      .sort((a, b) => b.count - a.count),
  };
}

/**
 * Cuenta productos con ofertas
 */
export async function countProductsOnSale(): Promise<any> {
  const products = await payload.find({
    collection: 'productos',
    where: {
      sale_price: { exists: true },
    },
    limit: 0,
  });

  return {
    total: products.totalDocs,
    description: 'Productos con precio de oferta (sale_price)',
  };
}

/**
 * Cuenta productos destacados
 */
export async function countFeaturedProducts(): Promise<any> {
  const products = await payload.find({
    collection: 'productos',
    where: {
      featured: { equals: true },
    },
    limit: 0,
  });

  return {
    total: products.totalDocs,
    description: 'Productos marcados como destacados',
  };
}

// ==================== PRODUCTOS COMPRADOS POR CLIENTE ====================

/**
 * Obtiene todos los productos que ha comprado un cliente
 */
export async function getCustomerPurchasedProducts(params: {
  customerId: string;
  period?: 'week' | 'month' | 'year' | 'all';
  limit?: number;
}): Promise<any> {
  const { customerId, period = 'all', limit = 1000 } = params;
  
  let dateFilter: any = {};
  if (period !== 'all') {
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
    dateFilter.createdAt = { greater_than_equal: start.toISOString() };
  }

  const orders = await payload.find({
    collection: 'ordenes',
    where: {
      user: { equals: customerId },
      ...dateFilter,
    },
    limit: 10000,
    depth: 3,
  });

  const productMap: Record<string, {
    product: any;
    totalQuantity: number;
    totalSpent: number;
    orderCount: number;
    firstPurchase: string;
    lastPurchase: string;
  }> = {};

  orders.docs.forEach((order: any) => {
    order.products?.forEach((item: any) => {
      const products = Array.isArray(item.product) ? item.product : [item.product];
      products.forEach((product: any) => {
        if (product && product.id) {
          const productId = product.id;
          const qty = parseInt(item.quantity || '1');
          const price = parseFloat(item.price || '0');
          
          if (!productMap[productId]) {
            productMap[productId] = {
              product: {
                id: product.id,
                title: product.title || 'Producto desconocido',
                sku: product.sku,
                code: product.code,
                price: product.price,
                category: product.categories?.[0]?.name || 'Sin categoría',
                rubro: product.rubro,
              },
              totalQuantity: 0,
              totalSpent: 0,
              orderCount: 0,
              firstPurchase: order.createdAt,
              lastPurchase: order.createdAt,
            };
          }
          
          productMap[productId].totalQuantity += qty;
          productMap[productId].totalSpent += price * qty;
          productMap[productId].orderCount++;
          
          if (order.createdAt < productMap[productId].firstPurchase) {
            productMap[productId].firstPurchase = order.createdAt;
          }
          if (order.createdAt > productMap[productId].lastPurchase) {
            productMap[productId].lastPurchase = order.createdAt;
          }
        }
      });
    });
  });

  const products = Object.values(productMap)
    .sort((a, b) => b.totalQuantity - a.totalQuantity)
    .slice(0, limit);

  return {
    customerId,
    period,
    totalProducts: products.length,
    totalUniqueProducts: products.length,
    products: products.map(p => ({
      product: p.product,
      totalQuantity: p.totalQuantity,
      totalSpent: p.totalSpent.toFixed(2),
      orderCount: p.orderCount,
      averagePrice: p.totalQuantity > 0 ? (p.totalSpent / p.totalQuantity).toFixed(2) : '0',
      firstPurchase: p.firstPurchase,
      lastPurchase: p.lastPurchase,
    })),
  };
}

/**
 * Obtiene productos más comprados por un cliente
 */
export async function getCustomerTopProducts(params: {
  customerId: string;
  limit?: number;
  period?: 'week' | 'month' | 'year' | 'all';
}): Promise<any> {
  const { customerId, limit = 10, period = 'all' } = params;
  
  const purchased = await getCustomerPurchasedProducts({ customerId, period, limit: 1000 });
  
  return {
    customerId,
    period,
    topProducts: purchased.products.slice(0, limit),
  };
}

/**
 * Obtiene productos comprados por categoría para un cliente
 */
export async function getCustomerProductsByCategory(params: {
  customerId: string;
  period?: 'week' | 'month' | 'year' | 'all';
}): Promise<any> {
  const { customerId, period = 'all' } = params;
  
  const purchased = await getCustomerPurchasedProducts({ customerId, period, limit: 1000 });
  
  const byCategory: Record<string, {
    category: string;
    products: any[];
    totalQuantity: number;
    totalSpent: number;
  }> = {};

  purchased.products.forEach((item: any) => {
    const category = item.product.category || 'Sin categoría';
    if (!byCategory[category]) {
      byCategory[category] = {
        category,
        products: [],
        totalQuantity: 0,
        totalSpent: 0,
      };
    }
    byCategory[category].products.push(item);
    byCategory[category].totalQuantity += item.totalQuantity;
    byCategory[category].totalSpent += parseFloat(item.totalSpent);
  });

  return {
    customerId,
    period,
    byCategory: Object.values(byCategory)
      .sort((a, b) => b.totalSpent - a.totalSpent)
      .map(cat => ({
        ...cat,
        totalSpent: cat.totalSpent.toFixed(2),
      })),
  };
}

/**
 * Obtiene productos comprados por rubro para un cliente
 */
export async function getCustomerProductsByRubro(params: {
  customerId: string;
  period?: 'week' | 'month' | 'year' | 'all';
}): Promise<any> {
  const { customerId, period = 'all' } = params;
  
  const purchased = await getCustomerPurchasedProducts({ customerId, period, limit: 1000 });
  
  const byRubro: Record<string, {
    rubro: string;
    products: any[];
    totalQuantity: number;
    totalSpent: number;
  }> = {};

  purchased.products.forEach((item: any) => {
    const rubro = item.product.rubro || 'Sin rubro';
    if (!byRubro[rubro]) {
      byRubro[rubro] = {
        rubro,
        products: [],
        totalQuantity: 0,
        totalSpent: 0,
      };
    }
    byRubro[rubro].products.push(item);
    byRubro[rubro].totalQuantity += item.totalQuantity;
    byRubro[rubro].totalSpent += parseFloat(item.totalSpent);
  });

  return {
    customerId,
    period,
    byRubro: Object.values(byRubro)
      .sort((a, b) => b.totalSpent - a.totalSpent)
      .map(rubro => ({
        ...rubro,
        totalSpent: rubro.totalSpent.toFixed(2),
      })),
  };
}

// ==================== ANÁLISIS DETALLADO DE PRODUCTOS ====================

/**
 * Obtiene estadísticas detalladas de productos
 */
export async function getProductStatistics(): Promise<any> {
  const products = await payload.find({
    collection: 'productos',
    limit: 10000,
  });

  let totalValue = 0;
  let totalUnits = 0;
  let withDiscount = 0;
  let featured = 0;
  let outOfStock = 0;
  let priceSum = 0;
  let minPrice = Infinity;
  let maxPrice = 0;

  products.docs.forEach((p: any) => {
    const qty = p.quantity || 0;
    const price = p.price || 0;
    totalValue += qty * price;
    totalUnits += qty;
    priceSum += price;
    
    if (price < minPrice) minPrice = price;
    if (price > maxPrice) maxPrice = price;
    
    if (p.sale_price) withDiscount++;
    if (p.featured) featured++;
    if (qty === 0) outOfStock++;
  });

  return {
    totalProducts: products.totalDocs,
    totalValue: totalValue.toFixed(2),
    totalUnits,
    averagePrice: products.totalDocs > 0 ? (priceSum / products.totalDocs).toFixed(2) : '0',
    minPrice: minPrice === Infinity ? 0 : minPrice.toFixed(2),
    maxPrice: maxPrice.toFixed(2),
    withDiscount,
    featured,
    outOfStock,
    inStock: products.totalDocs - outOfStock,
  };
}

/**
 * Obtiene productos por rango de precios
 */
export async function getProductsByPriceRange(params: {
  minPrice?: number;
  maxPrice?: number;
  limit?: number;
}): Promise<any> {
  const { minPrice, maxPrice, limit = 50 } = params;
  
  const where: any = {};
  
  if (minPrice !== undefined || maxPrice !== undefined) {
    where.price = {};
    if (minPrice !== undefined) where.price.greater_than_equal = minPrice;
    if (maxPrice !== undefined) where.price.less_than_equal = maxPrice;
  }

  const products = await payload.find({
    collection: 'productos',
    where,
    limit,
    sort: 'price',
  });

  return {
    total: products.totalDocs,
    filters: { minPrice, maxPrice },
    products: products.docs.map((p: any) => ({
      id: p.id,
      title: p.title,
      sku: p.sku,
      price: p.price,
      salePrice: p.sale_price,
      quantity: p.quantity,
    })),
  };
}

/**
 * Obtiene productos con descuento
 */
export async function getProductsOnSale(params: {
  limit?: number;
  sortBy?: 'discount' | 'price';
}): Promise<any> {
  const { limit = 50, sortBy = 'discount' } = params;
  
  const products = await payload.find({
    collection: 'productos',
    where: {
      sale_price: { exists: true },
    },
    limit: 10000,
  });

  const withDiscount = products.docs
    .map((p: any) => {
      const price = p.price || 0;
      const salePrice = p.sale_price || 0;
      const discount = price > 0 ? ((price - salePrice) / price) * 100 : 0;
      
      return {
        id: p.id,
        title: p.title,
        sku: p.sku,
        price,
        salePrice,
        discount: discount.toFixed(2),
        quantity: p.quantity,
      };
    })
    .sort((a, b) => {
      if (sortBy === 'discount') {
        return parseFloat(b.discount) - parseFloat(a.discount);
      } else {
        return a.salePrice - b.salePrice;
      }
    })
    .slice(0, limit);

  return {
    total: products.totalDocs,
    products: withDiscount,
  };
}

/**
 * Obtiene productos destacados
 */
export async function getFeaturedProducts(params: {
  limit?: number;
}): Promise<any> {
  const { limit = 50 } = params;
  
  const products = await payload.find({
    collection: 'productos',
    where: {
      featured: { equals: true },
    },
    limit,
    sort: '-createdAt',
  });

  return {
    total: products.totalDocs,
    products: products.docs.map((p: any) => ({
      id: p.id,
      title: p.title,
      sku: p.sku,
      price: p.price,
      salePrice: p.sale_price,
      quantity: p.quantity,
      categories: p.categories?.map((c: any) => c.name || c) || [],
    })),
  };
}

/**
 * Obtiene productos sin stock
 */
export async function getOutOfStockProducts(params: {
  limit?: number;
}): Promise<any> {
  const { limit = 50 } = params;
  
  const products = await payload.find({
    collection: 'productos',
    where: {
      quantity: { equals: 0 },
    },
    limit,
    sort: '-createdAt',
  });

  return {
    total: products.totalDocs,
    products: products.docs.map((p: any) => ({
      id: p.id,
      title: p.title,
      sku: p.sku,
      price: p.price,
      categories: p.categories?.map((c: any) => c.name || c) || [],
    })),
  };
}

/**
 * Obtiene productos por rubro
 */
export async function getProductsByRubro(params: {
  rubro: string;
  limit?: number;
}): Promise<any> {
  const { rubro, limit = 50 } = params;
  
  const products = await payload.find({
    collection: 'productos',
    where: {
      rubro: { equals: rubro },
    },
    limit,
  });

  return {
    rubro,
    total: products.totalDocs,
    products: products.docs.map((p: any) => ({
      id: p.id,
      title: p.title,
      sku: p.sku,
      price: p.price,
      quantity: p.quantity,
      categories: p.categories?.map((c: any) => c.name || c) || [],
    })),
  };
}

// ==================== ANÁLISIS DETALLADO DE CLIENTES ====================

/**
 * Obtiene estadísticas detalladas de clientes
 */
export async function getCustomerDetailedStats(): Promise<any> {
  const users = await payload.find({
    collection: 'users',
    limit: 10000,
  });

  const orders = await payload.find({
    collection: 'ordenes',
    limit: 10000,
    depth: 1,
  });

  const customerData: Record<string, {
    name: string;
    email: string;
    orders: number;
    total: number;
    lastOrder: string;
    firstOrder: string;
  }> = {};

  orders.docs.forEach((order: any) => {
    const userId = order.user?.id || order.user;
    if (userId) {
      if (!customerData[userId]) {
        customerData[userId] = {
          name: order.user?.name || 'Desconocido',
          email: order.user?.email || '',
          orders: 0,
          total: 0,
          lastOrder: order.createdAt,
          firstOrder: order.createdAt,
        };
      }
      customerData[userId].orders++;
      customerData[userId].total += parseFloat(order.total || '0');
      if (order.createdAt > customerData[userId].lastOrder) {
        customerData[userId].lastOrder = order.createdAt;
      }
      if (order.createdAt < customerData[userId].firstOrder) {
        customerData[userId].firstOrder = order.createdAt;
      }
    }
  });

  const customersWithOrders = Object.keys(customerData).length;
  const customersWithoutOrders = users.totalDocs - customersWithOrders;
  
  const totalSpent = Object.values(customerData).reduce((sum, c) => sum + c.total, 0);
  const averageOrderValue = customersWithOrders > 0 
    ? totalSpent / customersWithOrders 
    : 0;

  return {
    totalCustomers: users.totalDocs,
    customersWithOrders,
    customersWithoutOrders,
    totalRevenue: totalSpent.toFixed(2),
    averageCustomerValue: averageOrderValue.toFixed(2),
    conversionRate: users.totalDocs > 0 
      ? ((customersWithOrders / users.totalDocs) * 100).toFixed(2) + '%'
      : '0%',
  };
}

/**
 * Obtiene clientes sin compras
 */
export async function getCustomersWithoutOrders(params: {
  limit?: number;
}): Promise<any> {
  const { limit = 50 } = params;
  
  const users = await payload.find({
    collection: 'users',
    limit: 10000,
  });

  const orders = await payload.find({
    collection: 'ordenes',
    limit: 10000,
    depth: 1,
  });

  const customersWithOrders = new Set(
    orders.docs.map((o: any) => o.user?.id || o.user).filter(Boolean)
  );

  const customersWithoutOrders = users.docs
    .filter((u: any) => !customersWithOrders.has(u.id))
    .slice(0, limit)
    .map((u: any) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      phone: u.phone,
    }));

  return {
    total: customersWithoutOrders.length,
    customers: customersWithoutOrders,
  };
}

/**
 * Obtiene clientes inactivos (sin compras en un período)
 */
export async function getInactiveCustomers(params: {
  period?: 'month' | 'quarter' | 'year';
  limit?: number;
}): Promise<any> {
  const { period = 'month', limit = 50 } = params;
  
  const now = new Date();
  const cutoff = new Date();
  
  switch (period) {
    case 'month':
      cutoff.setMonth(now.getMonth() - 1);
      break;
    case 'quarter':
      cutoff.setMonth(now.getMonth() - 3);
      break;
    case 'year':
      cutoff.setFullYear(now.getFullYear() - 1);
      break;
  }

  const orders = await payload.find({
    collection: 'ordenes',
    where: {
      createdAt: { greater_than_equal: cutoff.toISOString() },
    },
    limit: 10000,
    depth: 1,
  });

  const activeCustomers = new Set(
    orders.docs.map((o: any) => o.user?.id || o.user).filter(Boolean)
  );

  const allUsers = await payload.find({
    collection: 'users',
    limit: 10000,
  });

  const inactiveCustomers = allUsers.docs
    .filter((u: any) => !activeCustomers.has(u.id))
    .slice(0, limit)
    .map((u: any) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      phone: u.phone,
    }));

  return {
    period,
    cutoffDate: cutoff.toISOString(),
    total: inactiveCustomers.length,
    customers: inactiveCustomers,
  };
}

// ==================== ANÁLISIS DE ÓRDENES ====================

/**
 * Cuenta órdenes por estado
 */
export async function countOrdersByStatus(): Promise<any> {
  const orders = await payload.find({
    collection: 'ordenes',
    limit: 10000,
    depth: 1,
  });

  const statusCounts: Record<string, number> = {};
  
  orders.docs.forEach((order: any) => {
    const status = order.status?.name || 'Sin estado';
    statusCounts[status] = (statusCounts[status] || 0) + 1;
  });

  return {
    total: orders.totalDocs,
    byStatus: Object.entries(statusCounts)
      .map(([status, count]) => ({ status, count }))
      .sort((a, b) => b.count - a.count),
  };
}

/**
 * Obtiene órdenes por rango de montos
 */
export async function getOrdersByAmountRange(params: {
  minAmount?: number;
  maxAmount?: number;
  limit?: number;
}): Promise<any> {
  const { minAmount, maxAmount, limit = 50 } = params;
  
  const orders = await payload.find({
    collection: 'ordenes',
    limit: 10000,
    depth: 1,
  });

  const filtered = orders.docs
    .filter((order: any) => {
      const total = parseFloat(order.total || '0');
      if (minAmount !== undefined && total < minAmount) return false;
      if (maxAmount !== undefined && total > maxAmount) return false;
      return true;
    })
    .slice(0, limit)
    .map((order: any) => ({
      number: order.number,
      total: order.total,
      status: order.status?.name,
      customer: order.user?.name,
      date: order.createdAt,
    }));

  return {
    total: filtered.length,
    filters: { minAmount, maxAmount },
    orders: filtered,
  };
}

/**
 * Obtiene órdenes promedio por día/semana/mes
 */
export async function getAverageOrdersPerPeriod(params: {
  period: 'day' | 'week' | 'month';
  startDate?: string;
  endDate?: string;
}): Promise<any> {
  const { period, startDate, endDate } = params;
  
  let dateFilter: any = {};
  if (startDate || endDate) {
    dateFilter.createdAt = {};
    if (startDate) dateFilter.createdAt.greater_than_equal = startDate;
    if (endDate) dateFilter.createdAt.less_than_equal = endDate;
  }

  const orders = await payload.find({
    collection: 'ordenes',
    where: dateFilter,
    limit: 10000,
  });

  if (orders.totalDocs === 0) {
    return {
      period,
      average: 0,
      totalOrders: 0,
      totalPeriods: 0,
    };
  }

  // Calcular número de períodos
  const firstOrder = orders.docs[orders.docs.length - 1];
  const lastOrder = orders.docs[0];
  const start = new Date(firstOrder.createdAt);
  const end = new Date(lastOrder.createdAt);
  
  let periods = 0;
  switch (period) {
    case 'day':
      periods = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) || 1;
      break;
    case 'week':
      periods = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24 * 7)) || 1;
      break;
    case 'month':
      periods = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24 * 30)) || 1;
      break;
  }

  return {
    period,
    totalOrders: orders.totalDocs,
    totalPeriods: periods,
    average: (orders.totalDocs / periods).toFixed(2),
    startDate: start.toISOString(),
    endDate: end.toISOString(),
  };
}

// Exportar todas las funciones
export const queryFunctionsAdditional: Record<string, Function> = {
  // Conteo de productos
  countProducts,
  countProductsByCategory,
  countProductsByStockLevel,
  countProductsByRubro,
  countProductsOnSale,
  countFeaturedProducts,
  
  // Productos comprados por cliente
  getCustomerPurchasedProducts,
  getCustomerTopProducts,
  getCustomerProductsByCategory,
  getCustomerProductsByRubro,
  
  // Análisis detallado de productos
  getProductStatistics,
  getProductsByPriceRange,
  getProductsOnSale,
  getFeaturedProducts,
  getOutOfStockProducts,
  getProductsByRubro,
  
  // Análisis detallado de clientes
  getCustomerDetailedStats,
  getCustomersWithoutOrders,
  getInactiveCustomers,
  
  // Análisis de órdenes
  countOrdersByStatus,
  getOrdersByAmountRange,
  getAverageOrdersPerPeriod,
};

