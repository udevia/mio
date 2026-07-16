/**
 * Funciones extendidas de consulta a MongoDB para el agente de IA
 * Funciones adicionales para acceso completo a los datos
 * TODAS SON SOLO LECTURA - No modifican datos
 */

import payload from 'payload';
import {
  getSalesSummary,
  getTopSellingProducts,
  getInventoryValue,
  getCustomerStats,
  getPendingOrders,
  getSalesByCategory,
} from './queries';

// ==================== CONSULTAS BÁSICAS ====================

/**
 * Obtiene órdenes con filtros flexibles
 */
export async function getOrders(params: {
  filters?: any;
  limit?: number;
  page?: number;
  sort?: string;
  status?: string;
  startDate?: string;
  endDate?: string;
}): Promise<any> {
  const { filters = {}, limit = 50, page = 1, sort = '-createdAt', status, startDate, endDate } = params;
  
  const where: any = { ...filters };
  
  if (status) {
    const statusDoc = await payload.find({
      collection: 'status-orders',
      where: { name: { contains: status } },
      limit: 1,
    });
    if (statusDoc.docs.length > 0) {
      where.status = { equals: statusDoc.docs[0].id };
    }
  }
  
  if (startDate || endDate) {
    where.createdAt = {};
    if (startDate) where.createdAt.greater_than_equal = startDate;
    if (endDate) where.createdAt.less_than_equal = endDate;
  }

  const orders = await payload.find({
    collection: 'ordenes',
    where,
    sort,
    limit,
    page,
    depth: 2,
  });

  return {
    totalDocs: orders.totalDocs,
    totalPages: orders.totalPages,
    page: orders.page,
    docs: orders.docs.map((order: any) => ({
      id: order.id,
      number: order.number,
      total: order.total,
      status: order.status?.name || 'Sin estado',
      customer: order.user?.name || 'Cliente desconocido',
      customerEmail: order.user?.email,
      date: order.createdAt,
      productsCount: order.products?.length || 0,
    })),
  };
}

/**
 * Obtiene una orden específica por ID o número
 */
export async function getOrderById(params: {
  orderId?: string;
  orderNumber?: string;
}): Promise<any> {
  const { orderId, orderNumber } = params;
  
  if (!orderId && !orderNumber) {
    return { error: 'Debes proporcionar orderId o orderNumber' };
  }

  const where: any = {};
  if (orderId) where.id = { equals: orderId };
  if (orderNumber) where.number = { equals: orderNumber };

  const orders = await payload.find({
    collection: 'ordenes',
    where,
    limit: 1,
    depth: 3,
  });

  if (orders.docs.length === 0) {
    return { error: 'Orden no encontrada' };
  }

  const order = orders.docs[0];
  return {
    id: order.id,
    number: order.number,
    total: order.total,
    status: order.status?.name,
    customer: {
      name: order.user?.name,
      email: order.user?.email,
      phone: order.user?.phone,
    },
    address: order.address,
    products: order.products?.map((item: any) => ({
      product: item.product?.title || 'Producto desconocido',
      quantity: item.quantity,
      price: item.price,
      subtotal: parseFloat(item.price || '0') * parseInt(item.quantity || '1'),
    })),
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

/**
 * Obtiene órdenes por rango de fechas
 */
export async function getOrdersByDateRange(params: {
  startDate: string;
  endDate: string;
  status?: string;
  limit?: number;
}): Promise<any> {
  return getOrders({
    startDate: params.startDate,
    endDate: params.endDate,
    status: params.status,
    limit: params.limit || 100,
  });
}

/**
 * Obtiene productos con filtros flexibles
 */
export async function getProducts(params: {
  filters?: any;
  limit?: number;
  page?: number;
  sort?: string;
  categoryId?: string;
  minStock?: number;
  maxStock?: number;
}): Promise<any> {
  const { filters = {}, limit = 50, page = 1, sort = '-createdAt', categoryId, minStock, maxStock } = params;
  
  const where: any = { ...filters };
  
  if (categoryId) {
    where.categories = { contains: categoryId };
  }
  
  if (minStock !== undefined || maxStock !== undefined) {
    where.quantity = {};
    if (minStock !== undefined) where.quantity.greater_than_equal = minStock;
    if (maxStock !== undefined) where.quantity.less_than_equal = maxStock;
  }

  const products = await payload.find({
    collection: 'productos',
    where,
    sort,
    limit,
    page,
    depth: 1,
  });

  return {
    totalDocs: products.totalDocs,
    totalPages: products.totalPages,
    page: products.page,
    docs: products.docs.map((p: any) => ({
      id: p.id,
      title: p.title,
      sku: p.sku,
      code: p.code,
      price: p.price,
      salePrice: p.sale_price,
      quantity: p.quantity,
      categories: p.categories?.map((c: any) => c.name || c) || [],
      rubro: p.rubro,
    })),
  };
}

/**
 * Obtiene un producto específico por ID, SKU o código
 */
export async function getProductById(params: {
  productId?: string;
  sku?: string;
  code?: string;
}): Promise<any> {
  const { productId, sku, code } = params;
  
  if (!productId && !sku && !code) {
    return { error: 'Debes proporcionar productId, sku o code' };
  }

  const where: any = { or: [] };
  if (productId) where.or.push({ id: { equals: productId } });
  if (sku) where.or.push({ sku: { equals: sku } });
  if (code) where.or.push({ code: { equals: code } });

  const products = await payload.find({
    collection: 'productos',
    where,
    limit: 1,
    depth: 2,
  });

  if (products.docs.length === 0) {
    return { error: 'Producto no encontrado' };
  }

  const product = products.docs[0];
  return {
    id: product.id,
    title: product.title,
    description: product.descripcion,
    sku: product.sku,
    code: product.code,
    price: product.price,
    salePrice: product.sale_price,
    quantity: product.quantity,
    tax: product.tax,
    categories: product.categories?.map((c: any) => ({ id: c.id, name: c.name })) || [],
    rubro: product.rubro,
  };
}

/**
 * Obtiene productos por categoría
 */
export async function getProductsByCategory(params: {
  categoryId: string;
  limit?: number;
  sort?: string;
}): Promise<any> {
  return getProducts({
    categoryId: params.categoryId,
    limit: params.limit || 50,
    sort: params.sort || '-createdAt',
  });
}

/**
 * Obtiene productos por nivel de stock
 */
export async function getProductsByStock(params: {
  minStock?: number;
  maxStock?: number;
  limit?: number;
}): Promise<any> {
  return getProducts({
    minStock: params.minStock,
    maxStock: params.maxStock,
    limit: params.limit || 50,
    sort: 'quantity',
  });
}

/**
 * Obtiene todas las categorías
 */
export async function getCategories(params: {
  featured?: boolean;
  limit?: number;
}): Promise<any> {
  const { featured, limit = 100 } = params;
  
  const where: any = {};
  if (featured !== undefined) {
    where.featured = { equals: featured };
  }

  const categories = await payload.find({
    collection: 'categorias',
    where,
    limit,
    depth: 1,
  });

  return categories.docs.map((cat: any) => ({
    id: cat.id,
    name: cat.name,
    slug: cat.slug,
    featured: cat.featured,
    children: cat.children?.map((c: any) => ({ id: c.id, name: c.name })) || [],
  }));
}

/**
 * Obtiene una categoría específica
 */
export async function getCategoryById(params: {
  categoryId: string;
  includeProducts?: boolean;
}): Promise<any> {
  const { categoryId, includeProducts = false } = params;
  
  const category = await payload.findByID({
    collection: 'categorias',
    id: categoryId,
    depth: 1,
  });

  if (!category) {
    return { error: 'Categoría no encontrada' };
  }

  const result: any = {
    id: category.id,
    name: category.name,
    slug: category.slug,
    featured: category.featured,
    children: category.children?.map((c: any) => ({ id: c.id, name: c.name })) || [],
  };

  if (includeProducts) {
    const products = await getProductsByCategory({ categoryId });
    result.products = products.docs;
    result.productsCount = products.totalDocs;
  }

  return result;
}

/**
 * Obtiene usuarios/clientes
 */
export async function getUsers(params: {
  filters?: any;
  limit?: number;
  role?: string;
}): Promise<any> {
  const { filters = {}, limit = 50, role } = params;
  
  const where: any = { ...filters };
  if (role) {
    where.role = { equals: role };
  }

  const users = await payload.find({
    collection: 'users',
    where,
    limit,
    depth: 1,
  });

  return users.docs.map((user: any) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
  }));
}

/**
 * Obtiene un usuario específico
 */
export async function getUserById(params: {
  userId: string;
  includeOrders?: boolean;
}): Promise<any> {
  const { userId, includeOrders = false } = params;
  
  const user = await payload.findByID({
    collection: 'users',
    id: userId,
    depth: 1,
  });

  if (!user) {
    return { error: 'Usuario no encontrado' };
  }

  const result: any = {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
  };

  if (includeOrders) {
    const orders = await getOrders({ filters: { user: { equals: userId } } });
    result.orders = orders.docs;
    result.ordersCount = orders.totalDocs;
  }

  return result;
}

// ==================== ESTADÍSTICAS Y AGREGACIONES ====================

/**
 * Obtiene el resumen de revenue (ingresos)
 */
export async function getRevenue(params: {
  period?: 'today' | 'week' | 'month' | 'year';
  startDate?: string;
  endDate?: string;
  groupBy?: 'day' | 'week' | 'month';
}): Promise<any> {
  const sales = await getSalesSummary(params);
  
  return {
    totalRevenue: sales.totalSales,
    currency: 'USD',
    period: params.period || 'custom',
    ...sales,
  };
}

/**
 * Obtiene revenue por período con agrupación
 */
export async function getRevenueByPeriod(params: {
  startDate: string;
  endDate: string;
  groupBy: 'day' | 'week' | 'month';
}): Promise<any> {
  const orders = await getOrdersByDateRange({
    startDate: params.startDate,
    endDate: params.endDate,
    limit: 10000,
  });

  // Agrupar por período
  const grouped: Record<string, { orders: number; revenue: number }> = {};
  
  orders.docs.forEach((order: any) => {
    const date = new Date(order.date);
    let key: string;
    
    switch (params.groupBy) {
      case 'day':
        key = date.toISOString().split('T')[0];
        break;
      case 'week':
        const weekStart = new Date(date);
        weekStart.setDate(date.getDate() - date.getDay());
        key = weekStart.toISOString().split('T')[0];
        break;
      case 'month':
        key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
        break;
      default:
        key = date.toISOString().split('T')[0];
    }
    
    if (!grouped[key]) {
      grouped[key] = { orders: 0, revenue: 0 };
    }
    grouped[key].orders++;
    grouped[key].revenue += parseFloat(order.total || '0');
  });

  return Object.entries(grouped)
    .map(([period, data]) => ({
      period,
      orders: data.orders,
      revenue: data.revenue.toFixed(2),
    }))
    .sort((a, b) => a.period.localeCompare(b.period));
}

/**
 * Obtiene el valor promedio de orden
 */
export async function getAverageOrderValue(params: {
  period?: 'today' | 'week' | 'month' | 'year';
  startDate?: string;
  endDate?: string;
}): Promise<any> {
  const sales = await getSalesSummary(params);
  
  return {
    averageOrderValue: sales.averageOrderValue,
    totalOrders: sales.totalOrders,
    totalSales: sales.totalSales,
    currency: 'USD',
  };
}

/**
 * Obtiene el total de ventas
 */
export async function getTotalSales(params: {
  period?: 'today' | 'week' | 'month' | 'year';
  startDate?: string;
  endDate?: string;
}): Promise<any> {
  const sales = await getSalesSummary(params);
  
  return {
    totalSales: sales.totalSales,
    totalOrders: sales.totalOrders,
    currency: 'USD',
  };
}

/**
 * Obtiene los mejores productos (top sellers)
 */
export async function getBestSellers(params: {
  limit?: number;
  period?: 'week' | 'month' | 'year';
}): Promise<any> {
  return getTopSellingProducts(params);
}

/**
 * Obtiene el rendimiento de un producto específico
 */
export async function getProductPerformance(params: {
  productId: string;
  period?: 'week' | 'month' | 'year';
}): Promise<any> {
  const { productId, period = 'month' } = params;
  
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
    depth: 3,
  });

  let totalSold = 0;
  let totalRevenue = 0;
  let orderCount = 0;

  orders.docs.forEach((order: any) => {
    order.products?.forEach((item: any) => {
      const products = Array.isArray(item.product) ? item.product : [item.product];
      products.forEach((product: any) => {
        if (product?.id === productId) {
          totalSold += parseInt(item.quantity || '1');
          totalRevenue += parseFloat(item.price || '0') * parseInt(item.quantity || '1');
          orderCount++;
        }
      });
    });
  });

  const product = await getProductById({ productId });
  
  return {
    product: product.title || 'Producto desconocido',
    period,
    unitsSold: totalSold,
    revenue: totalRevenue.toFixed(2),
    ordersCount: orderCount,
    averagePrice: totalSold > 0 ? (totalRevenue / totalSold).toFixed(2) : '0',
  };
}


/**
 * Obtiene órdenes de un cliente específico
 */
export async function getCustomerOrders(params: {
  customerId: string;
  period?: 'week' | 'month' | 'year';
  limit?: number;
}): Promise<any> {
  const { customerId, period, limit = 50 } = params;
  
  let startDate: string | undefined;
  if (period) {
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
    startDate = start.toISOString();
  }

  return getOrders({
    filters: { user: { equals: customerId } },
    startDate,
    limit,
    sort: '-createdAt',
  });
}

/**
 * Obtiene el valor de vida del cliente (LTV)
 */
export async function getCustomerLifetimeValue(params: {
  customerId: string;
}): Promise<any> {
  const orders = await getCustomerOrders({ customerId: params.customerId, limit: 10000 });
  
  const totalSpent = orders.docs.reduce((sum: number, order: any) => {
    return sum + parseFloat(order.total || '0');
  }, 0);

  const firstOrder = orders.docs[orders.docs.length - 1];
  const lastOrder = orders.docs[0];
  
  return {
    customerId: params.customerId,
    totalOrders: orders.totalDocs,
    totalSpent: totalSpent.toFixed(2),
    averageOrderValue: orders.totalDocs > 0 ? (totalSpent / orders.totalDocs).toFixed(2) : '0',
    firstOrderDate: firstOrder?.date,
    lastOrderDate: lastOrder?.date,
    currency: 'USD',
  };
}

/**
 * Obtiene clientes nuevos en un período
 */
export async function getNewCustomers(params: {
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

  const orders = await payload.find({
    collection: 'ordenes',
    where: {
      createdAt: { greater_than_equal: start.toISOString() },
    },
    limit: 10000,
    depth: 1,
  });

  // Encontrar clientes que hicieron su primera compra en este período
  const customerFirstOrders: Record<string, string> = {};
  const allOrders = await payload.find({
    collection: 'ordenes',
    limit: 100000,
    depth: 1,
  });

  allOrders.docs.forEach((order: any) => {
    const userId = order.user?.id || order.user;
    if (userId && !customerFirstOrders[userId]) {
      customerFirstOrders[userId] = order.createdAt;
    }
  });

  const newCustomers: any[] = [];
  orders.docs.forEach((order: any) => {
    const userId = order.user?.id || order.user;
    if (userId && customerFirstOrders[userId] >= start.toISOString()) {
      if (!newCustomers.find(c => c.id === userId)) {
        newCustomers.push({
          id: userId,
          name: order.user?.name || 'Cliente desconocido',
          email: order.user?.email,
          firstOrderDate: customerFirstOrders[userId],
        });
      }
    }
  });

  return {
    period,
    count: newCustomers.length,
    customers: newCustomers,
  };
}

/**
 * Obtiene clientes recurrentes
 */
export async function getRepeatCustomers(params: {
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

  const orders = await payload.find({
    collection: 'ordenes',
    where: {
      createdAt: { greater_than_equal: start.toISOString() },
    },
    limit: 10000,
    depth: 1,
  });

  const customerOrderCount: Record<string, { name: string; email: string; orders: number }> = {};
  
  orders.docs.forEach((order: any) => {
    const userId = order.user?.id || order.user;
    if (userId) {
      if (!customerOrderCount[userId]) {
        customerOrderCount[userId] = {
          name: order.user?.name || 'Cliente desconocido',
          email: order.user?.email || '',
          orders: 0,
        };
      }
      customerOrderCount[userId].orders++;
    }
  });

  const repeatCustomers = Object.entries(customerOrderCount)
    .filter(([_, data]) => data.orders > 1)
    .map(([id, data]) => ({
      id,
      ...data,
    }));

  return {
    period,
    count: repeatCustomers.length,
    customers: repeatCustomers,
  };
}

/**
 * Obtiene historial de compras de un cliente
 */
export async function getCustomerPurchaseHistory(params: {
  customerId: string;
  limit?: number;
}): Promise<any> {
  const orders = await getCustomerOrders({
    customerId: params.customerId,
    limit: params.limit || 20,
  });

  return {
    customerId: params.customerId,
    totalOrders: orders.totalDocs,
    orders: orders.docs.map((order: any) => ({
      number: order.number,
      total: order.total,
      status: order.status,
      date: order.date,
      productsCount: order.productsCount,
    })),
  };
}

// ==================== ANÁLISIS TEMPORALES ====================

/**
 * Obtiene ventas por rango de fechas con agrupación
 */
export async function getSalesByDateRange(params: {
  startDate: string;
  endDate: string;
  groupBy?: 'day' | 'week' | 'month';
}): Promise<any> {
  return getRevenueByPeriod({
    startDate: params.startDate,
    endDate: params.endDate,
    groupBy: params.groupBy || 'day',
  });
}

/**
 * Obtiene ventas de un mes específico
 */
export async function getSalesByMonth(params: {
  year: number;
  month: number;
}): Promise<any> {
  const startDate = `${params.year}-${String(params.month).padStart(2, '0')}-01`;
  const endDate = new Date(params.year, params.month, 0).toISOString().split('T')[0];
  
  return getSalesSummary({
    startDate,
    endDate,
  });
}

/**
 * Obtiene ventas de un día específico
 */
export async function getSalesByDay(params: {
  date: string; // YYYY-MM-DD
}): Promise<any> {
  return getSalesSummary({
    startDate: params.date,
    endDate: params.date,
  });
}

/**
 * Obtiene ventas de una semana específica
 */
export async function getSalesByWeek(params: {
  weekStart: string; // YYYY-MM-DD
  weekEnd: string; // YYYY-MM-DD
}): Promise<any> {
  return getSalesSummary({
    startDate: params.weekStart,
    endDate: params.weekEnd,
  });
}

/**
 * Obtiene tendencias de una métrica
 */
export async function getTrends(params: {
  metric: 'sales' | 'orders' | 'customers' | 'products';
  period: 'week' | 'month' | 'year';
  groupBy?: 'day' | 'week' | 'month';
}): Promise<any> {
  const { metric, period, groupBy = 'day' } = params;
  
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

  const startDate = start.toISOString().split('T')[0];
  const endDate = now.toISOString().split('T')[0];

  switch (metric) {
    case 'sales':
      return getRevenueByPeriod({ startDate, endDate, groupBy });
    case 'orders':
      const orders = await getOrdersByDateRange({ startDate, endDate, limit: 10000 });
      // Agrupar órdenes por período
      const grouped: Record<string, number> = {};
      orders.docs.forEach((order: any) => {
        const date = new Date(order.date);
        let key: string;
        switch (groupBy) {
          case 'day':
            key = date.toISOString().split('T')[0];
            break;
          case 'week':
            const weekStart = new Date(date);
            weekStart.setDate(date.getDate() - date.getDay());
            key = weekStart.toISOString().split('T')[0];
            break;
          case 'month':
            key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
            break;
          default:
            key = date.toISOString().split('T')[0];
        }
        grouped[key] = (grouped[key] || 0) + 1;
      });
      return Object.entries(grouped)
        .map(([period, count]) => ({ period, count }))
        .sort((a, b) => a.period.localeCompare(b.period));
    default:
      return { error: 'Métrica no soportada aún' };
  }
}

/**
 * Compara dos períodos
 */
export async function comparePeriods(params: {
  metric: 'sales' | 'orders' | 'customers';
  period1Start: string;
  period1End: string;
  period2Start: string;
  period2End: string;
}): Promise<any> {
  const { metric, period1Start, period1End, period2Start, period2End } = params;
  
  let period1Data: any;
  let period2Data: any;
  
  switch (metric) {
    case 'sales':
      period1Data = await getSalesSummary({ startDate: period1Start, endDate: period1End });
      period2Data = await getSalesSummary({ startDate: period2Start, endDate: period2End });
      break;
    case 'orders':
      const orders1 = await getOrdersByDateRange({ startDate: period1Start, endDate: period1End, limit: 10000 });
      const orders2 = await getOrdersByDateRange({ startDate: period2Start, endDate: period2End, limit: 10000 });
      period1Data = { totalOrders: orders1.totalDocs };
      period2Data = { totalOrders: orders2.totalDocs };
      break;
    default:
      return { error: 'Métrica no soportada' };
  }

  const period1Value = parseFloat(period1Data.totalSales || period1Data.totalOrders || '0');
  const period2Value = parseFloat(period2Data.totalSales || period2Data.totalOrders || '0');
  const difference = period2Value - period1Value;
  const percentageChange = period1Value > 0 ? ((difference / period1Value) * 100).toFixed(2) : '0';

  return {
    period1: {
      start: period1Start,
      end: period1End,
      value: period1Value.toFixed(2),
    },
    period2: {
      start: period2Start,
      end: period2End,
      value: period2Value.toFixed(2),
    },
    difference: difference.toFixed(2),
    percentageChange: `${percentageChange}%`,
    trend: difference > 0 ? 'up' : difference < 0 ? 'down' : 'stable',
  };
}

// ==================== ANÁLISIS POR CATEGORÍAS ====================

/**
 * Obtiene rendimiento de una categoría específica
 */
export async function getCategoryPerformance(params: {
  categoryId: string;
  period?: 'week' | 'month' | 'year';
}): Promise<any> {
  const { categoryId, period = 'month' } = params;
  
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
    depth: 3,
  });

  const category = await getCategoryById({ categoryId });
  let unitsSold = 0;
  let revenue = 0;
  let productsSold: Record<string, number> = {};

  orders.docs.forEach((order: any) => {
    order.products?.forEach((item: any) => {
      const products = Array.isArray(item.product) ? item.product : [item.product];
      products.forEach((product: any) => {
        if (product?.categories) {
          const cats = Array.isArray(product.categories) ? product.categories : [product.categories];
          const hasCategory = cats.some((c: any) => (c?.id || c) === categoryId);
          
          if (hasCategory) {
            const qty = parseInt(item.quantity || '1');
            const price = parseFloat(item.price || '0');
            unitsSold += qty;
            revenue += price * qty;
            
            const productId = product.id;
            productsSold[productId] = (productsSold[productId] || 0) + qty;
          }
        }
      });
    });
  });

  return {
    category: category.name,
    period,
    unitsSold,
    revenue: revenue.toFixed(2),
    productsCount: Object.keys(productsSold).length,
    topProducts: Object.entries(productsSold)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id, qty]) => ({ productId: id, unitsSold: qty })),
  };
}

/**
 * Compara dos categorías
 */
export async function compareCategories(params: {
  categoryIds: string[];
  period?: 'week' | 'month' | 'year';
  metric?: 'revenue' | 'units';
}): Promise<any> {
  const { categoryIds, period = 'month', metric = 'revenue' } = params;
  
  const results = await Promise.all(
    categoryIds.map(id => getCategoryPerformance({ categoryId: id, period }))
  );

  return results.map((result, index) => ({
    category: result.category,
    categoryId: categoryIds[index],
    value: metric === 'revenue' ? result.revenue : result.unitsSold,
    unitsSold: result.unitsSold,
    revenue: result.revenue,
  }));
}

// ==================== ANÁLISIS FINANCIEROS ====================

/**
 * Obtiene el profit (ganancia) - requiere cálculo de costos
 */
export async function getProfit(params: {
  period?: 'today' | 'week' | 'month' | 'year';
  startDate?: string;
  endDate?: string;
}): Promise<any> {
  // Por ahora retornamos revenue ya que no tenemos costos en el sistema
  const revenue = await getRevenue(params);
  
  return {
    revenue: revenue.totalRevenue,
    profit: revenue.totalRevenue, // Asumiendo que revenue = profit (sin costos)
    currency: 'USD',
    note: 'Profit calculado como revenue (no hay datos de costos disponibles)',
  };
}

/**
 * Obtiene el total de impuestos recaudados
 */
export async function getTotalTaxes(params: {
  period?: 'today' | 'week' | 'month' | 'year';
  startDate?: string;
  endDate?: string;
}): Promise<any> {
  let dateFilter: any = {};
  const now = new Date();
  
  if (params.period) {
    const start = new Date();
    switch (params.period) {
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
    dateFilter.createdAt = { greater_than_equal: start.toISOString() };
  } else if (params.startDate || params.endDate) {
    dateFilter.createdAt = {};
    if (params.startDate) dateFilter.createdAt.greater_than_equal = params.startDate;
    if (params.endDate) dateFilter.createdAt.less_than_equal = params.endDate;
  }

  const orders = await payload.find({
    collection: 'ordenes',
    where: dateFilter,
    limit: 10000,
    depth: 3,
  });

  let totalTaxes = 0;

  orders.docs.forEach((order: any) => {
    order.products?.forEach((item: any) => {
      const products = Array.isArray(item.product) ? item.product : [item.product];
      products.forEach((product: any) => {
        const taxRate = (product.tax || 0) / 100;
        const price = parseFloat(item.price || '0');
        const quantity = parseInt(item.quantity || '1');
        totalTaxes += price * quantity * taxRate;
      });
    });
  });

  return {
    totalTaxes: totalTaxes.toFixed(2),
    currency: 'USD',
    period: params.period || 'custom',
  };
}

/**
 * Obtiene desglose de revenue
 */
export async function getRevenueBreakdown(params: {
  period?: 'today' | 'week' | 'month' | 'year';
  groupBy: 'category' | 'product' | 'customer' | 'day' | 'week' | 'month';
}): Promise<any> {
  const { period = 'month', groupBy } = params;
  
  if (groupBy === 'category') {
    // getSalesByCategory solo acepta 'week' | 'month' | 'year', no 'today'
    const validPeriod = period === 'today' ? 'week' : (period === 'week' || period === 'month' || period === 'year' ? period : 'month');
    return getSalesByCategory({ period: validPeriod });
  }
  
  if (groupBy === 'day' || groupBy === 'week' || groupBy === 'month') {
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
    return getRevenueByPeriod({
      startDate: start.toISOString().split('T')[0],
      endDate: now.toISOString().split('T')[0],
      groupBy,
    });
  }
  
  return { error: 'GroupBy no soportado aún' };
}

/**
 * Obtiene el margen de ganancia
 */
export async function getProfitMargin(params: {
  period?: 'today' | 'week' | 'month' | 'year';
}): Promise<any> {
  const profit = await getProfit(params);
  const revenue = await getRevenue(params);
  
  // Sin datos de costos, asumimos 100% de margen
  return {
    revenue: revenue.totalRevenue,
    profit: profit.profit,
    margin: '100%',
    note: 'Margen calculado asumiendo que revenue = profit (no hay datos de costos)',
  };
}

// ==================== BÚSQUEDAS ====================

/**
 * Busca órdenes
 */
export async function searchOrders(params: {
  query: string;
  limit?: number;
}): Promise<any> {
  const { query, limit = 20 } = params;
  
  // Buscar por número de orden, nombre de cliente, email
  const orders = await payload.find({
    collection: 'ordenes',
    where: {
      or: [
        { number: { contains: query } },
      ],
    },
    limit,
    depth: 2,
  });

  // También buscar por cliente
  const users = await payload.find({
    collection: 'users',
    where: {
      or: [
        { name: { contains: query } },
        { email: { contains: query } },
      ],
    },
    limit: 10,
  });

  const userIds = users.docs.map((u: any) => u.id);
  let ordersByCustomer: any = { docs: [], totalDocs: 0 };
  
  if (userIds.length > 0) {
    ordersByCustomer = await payload.find({
      collection: 'ordenes',
      where: {
        user: { in: userIds.join(',') },
      },
      limit,
      depth: 2,
    });
  }

  const allOrders = [...orders.docs, ...ordersByCustomer.docs];
  const uniqueOrders = Array.from(new Map(allOrders.map((o: any) => [o.id, o])).values());

  return uniqueOrders.slice(0, limit).map((order: any) => ({
    number: order.number,
    total: order.total,
    status: order.status?.name,
    customer: order.user?.name,
    date: order.createdAt,
  }));
}

/**
 * Busca clientes
 */
export async function searchCustomers(params: {
  query: string;
  limit?: number;
}): Promise<any> {
  const { query, limit = 20 } = params;
  
  const users = await payload.find({
    collection: 'users',
    where: {
      or: [
        { name: { contains: query } },
        { email: { contains: query } },
        { phone: { contains: query } },
      ],
    },
    limit,
  });

  return users.docs.map((user: any) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
  }));
}

/**
 * Busca categorías
 */
export async function searchCategories(params: {
  query: string;
  limit?: number;
}): Promise<any> {
  const { query, limit = 20 } = params;
  
  const categories = await payload.find({
    collection: 'categorias',
    where: {
      name: { contains: query },
    },
    limit,
  });

  return categories.docs.map((cat: any) => ({
    id: cat.id,
    name: cat.name,
    slug: cat.slug,
    featured: cat.featured,
  }));
}

// ==================== ANÁLISIS COMBINADOS ====================

/**
 * Obtiene detalles completos de una orden
 */
export async function getOrderDetails(params: {
  orderId?: string;
  orderNumber?: string;
}): Promise<any> {
  return getOrderById(params);
}

/**
 * Obtiene dashboard de un cliente
 */
export async function getCustomerDashboard(params: {
  customerId: string;
  period?: 'week' | 'month' | 'year';
}): Promise<any> {
  const { customerId, period = 'month' } = params;
  
  const [customer, orders, ltv] = await Promise.all([
    getUserById({ userId: customerId }),
    getCustomerOrders({ customerId, period }),
    getCustomerLifetimeValue({ customerId }),
  ]);

  return {
    customer: {
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
    },
    period,
    ordersInPeriod: orders.totalDocs,
    lifetimeValue: ltv,
    recentOrders: orders.docs.slice(0, 5),
  };
}

/**
 * Obtiene dashboard de un producto
 */
export async function getProductDashboard(params: {
  productId: string;
  period?: 'week' | 'month' | 'year';
}): Promise<any> {
  const { productId, period = 'month' } = params;
  
  const [product, performance] = await Promise.all([
    getProductById({ productId }),
    getProductPerformance({ productId, period }),
  ]);

  return {
    product: {
      title: product.title,
      sku: product.sku,
      price: product.price,
      quantity: product.quantity,
    },
    period,
    performance,
  };
}

/**
 * Obtiene resumen general del negocio
 */
export async function getBusinessOverview(params: {
  period?: 'today' | 'week' | 'month' | 'year';
  includeMetrics?: string[];
}): Promise<any> {
  const { period = 'month', includeMetrics = ['sales', 'inventory', 'customers', 'orders'] } = params;
  
  const results: any = {};
  
  if (includeMetrics.includes('sales')) {
    results.sales = await getSalesSummary({ period });
  }
  
  if (includeMetrics.includes('inventory')) {
    results.inventory = await getInventoryValue();
  }
  
  if (includeMetrics.includes('customers')) {
    results.customers = await getCustomerStats();
  }
  
  if (includeMetrics.includes('orders')) {
    results.pendingOrders = await getPendingOrders();
  }

  return results;
}

/**
 * Obtiene KPIs del negocio
 */
export async function getKPIs(params: {
  period?: 'today' | 'week' | 'month' | 'year';
  metrics?: string[];
}): Promise<any> {
  const { period = 'month', metrics = ['revenue', 'orders', 'customers', 'aov'] } = params;
  
  const kpis: any = {};
  
  if (metrics.includes('revenue')) {
    // getRevenue acepta 'today' | 'week' | 'month' | 'year'
    const revenue = await getRevenue({ period: period as 'today' | 'week' | 'month' | 'year' });
    kpis.revenue = revenue.totalRevenue;
  }
  
  if (metrics.includes('orders')) {
    const sales = await getSalesSummary({ period: period as 'today' | 'week' | 'month' | 'year' });
    kpis.totalOrders = sales.totalOrders;
  }
  
  if (metrics.includes('customers')) {
    // getNewCustomers solo acepta 'week' | 'month' | 'year', no 'today'
    const validPeriod = period === 'today' ? 'week' : (period === 'week' || period === 'month' || period === 'year' ? period : 'month');
    const customers = await getNewCustomers({ period: validPeriod });
    kpis.newCustomers = customers.count;
  }
  
  if (metrics.includes('aov')) {
    const aov = await getAverageOrderValue({ period: period as 'today' | 'week' | 'month' | 'year' });
    kpis.averageOrderValue = aov.averageOrderValue;
  }

  return {
    period,
    kpis,
    currency: 'USD',
  };
}

// ==================== ANÁLISIS AVANZADOS ====================

/**
 * Obtiene distribución de ventas
 */
export async function getSalesDistribution(params: {
  period?: 'week' | 'month' | 'year';
  groupBy: 'category' | 'product' | 'customer' | 'day' | 'week' | 'month';
}): Promise<any> {
  return getRevenueBreakdown(params);
}

/**
 * Obtiene frecuencia de órdenes
 */
export async function getOrderFrequency(params: {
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

  const orders = await payload.find({
    collection: 'ordenes',
    where: {
      createdAt: { greater_than_equal: start.toISOString() },
    },
    limit: 10000,
    depth: 1,
  });

  const customerOrderCount: Record<string, number> = {};
  
  orders.docs.forEach((order: any) => {
    const userId = order.user?.id || order.user;
    if (userId) {
      customerOrderCount[userId] = (customerOrderCount[userId] || 0) + 1;
    }
  });

  const frequency: Record<number, number> = {};
  Object.values(customerOrderCount).forEach(count => {
    frequency[count] = (frequency[count] || 0) + 1;
  });

  return {
    period,
    distribution: Object.entries(frequency)
      .map(([orders, customers]) => ({
        orders: parseInt(orders),
        customers,
      }))
      .sort((a, b) => a.orders - b.orders),
  };
}

/**
 * Obtiene promedio de items por orden
 */
export async function getAverageItemsPerOrder(params: {
  period?: 'today' | 'week' | 'month' | 'year';
}): Promise<any> {
  let dateFilter: any = {};
  const now = new Date();
  
  if (params.period) {
    const start = new Date();
    switch (params.period) {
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
    dateFilter.createdAt = { greater_than_equal: start.toISOString() };
  }

  const orders = await payload.find({
    collection: 'ordenes',
    where: dateFilter,
    limit: 10000,
    depth: 1,
  });

  let totalItems = 0;
  orders.docs.forEach((order: any) => {
    totalItems += order.products?.length || 0;
  });

  return {
    period: params.period || 'all',
    totalOrders: orders.totalDocs,
    totalItems,
    averageItemsPerOrder: orders.totalDocs > 0 
      ? (totalItems / orders.totalDocs).toFixed(2) 
      : '0',
  };
}

/**
 * Obtiene tasa de conversión (requiere datos de visitas que no tenemos)
 */
export async function getConversionRate(params: {
  period?: 'week' | 'month' | 'year';
}): Promise<any> {
  // Sin datos de visitas, retornamos tasa de clientes con órdenes
  const stats = await getCustomerStats();
  
  return {
    period: params.period || 'all',
    conversionRate: stats.conversionRate,
    totalCustomers: stats.totalCustomers,
    customersWithOrders: stats.customersWithOrders,
    note: 'Tasa de conversión basada en clientes con al menos una orden',
  };
}

/**
 * Obtiene retención de clientes
 */
export async function getCustomerRetention(params: {
  period?: 'month' | 'quarter' | 'year';
}): Promise<any> {
  // Implementación simplificada: clientes que compraron en período anterior y actual
  const { period = 'month' } = params;
  
  const now = new Date();
  const currentStart = new Date();
  const previousStart = new Date();
  
  switch (period) {
    case 'month':
      currentStart.setMonth(now.getMonth() - 1);
      previousStart.setMonth(now.getMonth() - 2);
      break;
    case 'quarter':
      currentStart.setMonth(now.getMonth() - 3);
      previousStart.setMonth(now.getMonth() - 6);
      break;
    case 'year':
      currentStart.setFullYear(now.getFullYear() - 1);
      previousStart.setFullYear(now.getFullYear() - 2);
      break;
  }

  const [currentOrders, previousOrders] = await Promise.all([
    payload.find({
      collection: 'ordenes',
      where: {
        createdAt: { greater_than_equal: currentStart.toISOString() },
      },
      limit: 10000,
      depth: 1,
    }),
    payload.find({
      collection: 'ordenes',
      where: {
        createdAt: {
          greater_than_equal: previousStart.toISOString(),
          less_than: currentStart.toISOString(),
        },
      },
      limit: 10000,
      depth: 1,
    }),
  ]);

  const currentCustomers = new Set(
    currentOrders.docs.map((o: any) => o.user?.id || o.user).filter(Boolean)
  );
  const previousCustomers = new Set(
    previousOrders.docs.map((o: any) => o.user?.id || o.user).filter(Boolean)
  );

  const retainedCustomers = Array.from(currentCustomers).filter(id => previousCustomers.has(id));

  return {
    period,
    previousPeriodCustomers: previousCustomers.size,
    currentPeriodCustomers: currentCustomers.size,
    retainedCustomers: retainedCustomers.length,
    retentionRate: previousCustomers.size > 0
      ? ((retainedCustomers.length / previousCustomers.size) * 100).toFixed(2) + '%'
      : '0%',
  };
}

// Exportar todas las funciones nuevas
export const queryFunctionsExtended: Record<string, Function> = {
  // Nuevas funciones básicas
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
  
  // Nuevas funciones de estadísticas
  getRevenue,
  getRevenueByPeriod,
  getAverageOrderValue,
  getTotalSales,
  getBestSellers,
  getProductPerformance,
  getCustomerOrders,
  getCustomerLifetimeValue,
  getNewCustomers,
  getRepeatCustomers,
  getCustomerPurchaseHistory,
  
  // Nuevas funciones temporales
  getSalesByDateRange,
  getSalesByMonth,
  getSalesByDay,
  getSalesByWeek,
  getTrends,
  comparePeriods,
  
  // Nuevas funciones de categorías
  getCategoryPerformance,
  compareCategories,
  
  // Nuevas funciones financieras
  getProfit,
  getTotalTaxes,
  getRevenueBreakdown,
  getProfitMargin,
  
  // Nuevas funciones de búsqueda
  searchOrders,
  searchCustomers,
  searchCategories,
  
  // Nuevas funciones combinadas
  getOrderDetails,
  getCustomerDashboard,
  getProductDashboard,
  getBusinessOverview,
  getKPIs,
  
  // Nuevas funciones avanzadas
  getSalesDistribution,
  getOrderFrequency,
  getAverageItemsPerOrder,
  getConversionRate,
  getCustomerRetention,
};

