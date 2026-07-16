/**
 * Definición de herramientas (tools) para el agente de IA
 * Estas herramientas permiten al LLM consultar datos del negocio
 */

import { GroqTool } from './groq-client';

export const agentTools: GroqTool[] = [
  {
    type: 'function',
    function: {
      name: 'getSalesSummary',
      description: 'Obtiene un resumen de ventas para un período específico. Incluye total de órdenes, monto total de ventas, promedio por orden y desglose por estado.',
      parameters: {
        type: 'object',
        properties: {
          period: {
            type: 'string',
            enum: ['today', 'week', 'month', 'year'],
            description: 'Período predefinido: hoy, última semana, último mes o último año',
          },
          startDate: {
            type: 'string',
            description: 'Fecha de inicio en formato ISO (YYYY-MM-DD). Usar solo si no se especifica period.',
          },
          endDate: {
            type: 'string',
            description: 'Fecha de fin en formato ISO (YYYY-MM-DD). Usar solo si no se especifica period.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getRecentOrders',
      description: 'Obtiene las órdenes más recientes. Puede filtrar por estado.',
      parameters: {
        type: 'object',
        properties: {
          limit: {
            type: 'number',
            description: 'Cantidad máxima de órdenes a retornar (default: 10)',
          },
          status: {
            type: 'string',
            description: 'Filtrar por estado de la orden (ej: pendiente, entregado, procesando)',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getPendingOrders',
      description: 'Obtiene todas las órdenes pendientes de despacho o procesamiento.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getLowStockProducts',
      description: 'Obtiene productos con bajo inventario/stock.',
      parameters: {
        type: 'object',
        properties: {
          threshold: {
            type: 'number',
            description: 'Umbral de cantidad para considerar bajo stock (default: 10 unidades)',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getTopSellingProducts',
      description: 'Obtiene los productos más vendidos en un período.',
      parameters: {
        type: 'object',
        properties: {
          limit: {
            type: 'number',
            description: 'Cantidad de productos a retornar (default: 10)',
          },
          period: {
            type: 'string',
            enum: ['week', 'month', 'year'],
            description: 'Período a analizar (default: month)',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'searchProducts',
      description: 'Busca productos por nombre, SKU o código interno.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Término de búsqueda (nombre, SKU o código)',
          },
          limit: {
            type: 'number',
            description: 'Cantidad máxima de resultados (default: 20)',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getInventoryValue',
      description: 'Calcula el valor total del inventario (cantidad x precio de todos los productos).',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getCustomerStats',
      description: 'Obtiene estadísticas generales de clientes: total de clientes, clientes con compras, tasa de conversión.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getTopCustomers',
      description: 'Obtiene los mejores clientes ordenados por monto total o cantidad de órdenes.',
      parameters: {
        type: 'object',
        properties: {
          limit: {
            type: 'number',
            description: 'Cantidad de clientes a retornar (default: 10)',
          },
          sortBy: {
            type: 'string',
            enum: ['orders', 'total'],
            description: 'Ordenar por cantidad de órdenes o monto total gastado',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getCustomerInfo',
      description: 'Busca información detallada de un cliente específico incluyendo su historial de compras.',
      parameters: {
        type: 'object',
        properties: {
          email: {
            type: 'string',
            description: 'Email del cliente',
          },
          name: {
            type: 'string',
            description: 'Nombre del cliente',
          },
          phone: {
            type: 'string',
            description: 'Teléfono del cliente',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getSalesByCategory',
      description: 'Obtiene las ventas desglosadas por categoría de producto.',
      parameters: {
        type: 'object',
        properties: {
          period: {
            type: 'string',
            enum: ['week', 'month', 'year'],
            description: 'Período a analizar (default: month)',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getExchangeRate',
      description: 'Obtiene la tasa de cambio actual configurada en el sistema (VES por USD).',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getBusinessSummary',
      description: 'Obtiene un resumen completo del negocio: ventas del mes, inventario, clientes, tasa de cambio y órdenes pendientes. Ideal para una vista general rápida.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  // ==================== CONSULTAS BÁSICAS ====================
  {
    type: 'function',
    function: {
      name: 'getOrders',
      description: 'Obtiene órdenes con filtros flexibles. Puede filtrar por estado, fechas, y otros criterios.',
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', description: 'Filtrar por estado de orden' },
          startDate: { type: 'string', description: 'Fecha inicio (YYYY-MM-DD)' },
          endDate: { type: 'string', description: 'Fecha fin (YYYY-MM-DD)' },
          limit: { type: 'number', description: 'Cantidad máxima (default: 50)' },
          page: { type: 'number', description: 'Página (default: 1)' },
          sort: { type: 'string', description: 'Ordenar por campo (ej: -createdAt)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getOrderById',
      description: 'Obtiene una orden específica por ID o número de orden. Incluye todos los detalles: productos, cliente, dirección, etc.',
      parameters: {
        type: 'object',
        properties: {
          orderId: { type: 'string', description: 'ID de la orden' },
          orderNumber: { type: 'string', description: 'Número de orden (ej: ORD-00001)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getOrdersByDateRange',
      description: 'Obtiene órdenes en un rango de fechas específico.',
      parameters: {
        type: 'object',
        properties: {
          startDate: { type: 'string', description: 'Fecha inicio (YYYY-MM-DD)', required: true },
          endDate: { type: 'string', description: 'Fecha fin (YYYY-MM-DD)', required: true },
          status: { type: 'string', description: 'Filtrar por estado' },
          limit: { type: 'number', description: 'Cantidad máxima (default: 100)' },
        },
        required: ['startDate', 'endDate'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getProducts',
      description: 'Obtiene productos con filtros flexibles. Puede filtrar por categoría, stock, etc.',
      parameters: {
        type: 'object',
        properties: {
          categoryId: { type: 'string', description: 'Filtrar por ID de categoría' },
          minStock: { type: 'number', description: 'Stock mínimo' },
          maxStock: { type: 'number', description: 'Stock máximo' },
          limit: { type: 'number', description: 'Cantidad máxima (default: 50)' },
          sort: { type: 'string', description: 'Ordenar por campo' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getProductById',
      description: 'Obtiene un producto específico por ID, SKU o código interno. Incluye todos los detalles.',
      parameters: {
        type: 'object',
        properties: {
          productId: { type: 'string', description: 'ID del producto' },
          sku: { type: 'string', description: 'SKU del producto' },
          code: { type: 'string', description: 'Código interno del producto' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getProductsByCategory',
      description: 'Obtiene todos los productos de una categoría específica.',
      parameters: {
        type: 'object',
        properties: {
          categoryId: { type: 'string', description: 'ID de la categoría', required: true },
          limit: { type: 'number', description: 'Cantidad máxima (default: 50)' },
          sort: { type: 'string', description: 'Ordenar por campo' },
        },
        required: ['categoryId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getProductsByStock',
      description: 'Obtiene productos filtrados por nivel de stock (mínimo y/o máximo).',
      parameters: {
        type: 'object',
        properties: {
          minStock: { type: 'number', description: 'Stock mínimo' },
          maxStock: { type: 'number', description: 'Stock máximo' },
          limit: { type: 'number', description: 'Cantidad máxima (default: 50)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getCategories',
      description: 'Obtiene todas las categorías. Puede filtrar por destacadas.',
      parameters: {
        type: 'object',
        properties: {
          featured: { type: 'boolean', description: 'Solo categorías destacadas' },
          limit: { type: 'number', description: 'Cantidad máxima (default: 100)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getCategoryById',
      description: 'Obtiene una categoría específica. Opcionalmente incluye sus productos.',
      parameters: {
        type: 'object',
        properties: {
          categoryId: { type: 'string', description: 'ID de la categoría', required: true },
          includeProducts: { type: 'boolean', description: 'Incluir productos de la categoría (default: false)' },
        },
        required: ['categoryId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getUsers',
      description: 'Obtiene usuarios/clientes. Puede filtrar por rol.',
      parameters: {
        type: 'object',
        properties: {
          role: { type: 'string', description: 'Filtrar por rol' },
          limit: { type: 'number', description: 'Cantidad máxima (default: 50)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getUserById',
      description: 'Obtiene un usuario específico. Opcionalmente incluye sus órdenes.',
      parameters: {
        type: 'object',
        properties: {
          userId: { type: 'string', description: 'ID del usuario', required: true },
          includeOrders: { type: 'boolean', description: 'Incluir órdenes del usuario (default: false)' },
        },
        required: ['userId'],
      },
    },
  },
  // ==================== ESTADÍSTICAS Y AGREGACIONES ====================
  {
    type: 'function',
    function: {
      name: 'getRevenue',
      description: 'Obtiene el revenue (ingresos) total para un período. Similar a getSalesSummary pero enfocado en ingresos.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['today', 'week', 'month', 'year'] },
          startDate: { type: 'string', description: 'Fecha inicio (YYYY-MM-DD)' },
          endDate: { type: 'string', description: 'Fecha fin (YYYY-MM-DD)' },
          groupBy: { type: 'string', enum: ['day', 'week', 'month'], description: 'Agrupar resultados' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getRevenueByPeriod',
      description: 'Obtiene revenue agrupado por período (día, semana o mes) en un rango de fechas.',
      parameters: {
        type: 'object',
        properties: {
          startDate: { type: 'string', description: 'Fecha inicio (YYYY-MM-DD)', required: true },
          endDate: { type: 'string', description: 'Fecha fin (YYYY-MM-DD)', required: true },
          groupBy: { type: 'string', enum: ['day', 'week', 'month'], description: 'Agrupar por día, semana o mes', required: true },
        },
        required: ['startDate', 'endDate', 'groupBy'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getTotalSales',
      description: 'Obtiene el total de ventas (monto y cantidad de órdenes) para un período.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['today', 'week', 'month', 'year'] },
          startDate: { type: 'string', description: 'Fecha inicio (YYYY-MM-DD)' },
          endDate: { type: 'string', description: 'Fecha fin (YYYY-MM-DD)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getBestSellers',
      description: 'Obtiene los productos más vendidos (best sellers). Alias de getTopSellingProducts.',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'number', description: 'Cantidad de productos (default: 10)' },
          period: { type: 'string', enum: ['week', 'month', 'year'], description: 'Período (default: month)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getProductPerformance',
      description: 'Obtiene el rendimiento de un producto específico: unidades vendidas, revenue, número de órdenes.',
      parameters: {
        type: 'object',
        properties: {
          productId: { type: 'string', description: 'ID del producto', required: true },
          period: { type: 'string', enum: ['week', 'month', 'year'], description: 'Período (default: month)' },
        },
        required: ['productId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getCustomerOrders',
      description: 'Obtiene todas las órdenes de un cliente específico. Puede filtrar por período.',
      parameters: {
        type: 'object',
        properties: {
          customerId: { type: 'string', description: 'ID del cliente', required: true },
          period: { type: 'string', enum: ['week', 'month', 'year'], description: 'Filtrar por período' },
          limit: { type: 'number', description: 'Cantidad máxima (default: 50)' },
        },
        required: ['customerId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getCustomerLifetimeValue',
      description: 'Obtiene el valor de vida del cliente (LTV): total gastado, promedio por orden, primera y última compra.',
      parameters: {
        type: 'object',
        properties: {
          customerId: { type: 'string', description: 'ID del cliente', required: true },
        },
        required: ['customerId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getNewCustomers',
      description: 'Obtiene clientes nuevos (que hicieron su primera compra) en un período específico.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['week', 'month', 'year'], description: 'Período (default: month)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getRepeatCustomers',
      description: 'Obtiene clientes recurrentes (que compraron más de una vez) en un período.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['week', 'month', 'year'], description: 'Período (default: month)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getCustomerPurchaseHistory',
      description: 'Obtiene el historial completo de compras de un cliente.',
      parameters: {
        type: 'object',
        properties: {
          customerId: { type: 'string', description: 'ID del cliente', required: true },
          limit: { type: 'number', description: 'Cantidad máxima de órdenes (default: 20)' },
        },
        required: ['customerId'],
      },
    },
  },
  // ==================== ANÁLISIS TEMPORALES ====================
  {
    type: 'function',
    function: {
      name: 'getSalesByDateRange',
      description: 'Obtiene ventas en un rango de fechas con agrupación opcional (por día, semana o mes).',
      parameters: {
        type: 'object',
        properties: {
          startDate: { type: 'string', description: 'Fecha inicio (YYYY-MM-DD)', required: true },
          endDate: { type: 'string', description: 'Fecha fin (YYYY-MM-DD)', required: true },
          groupBy: { type: 'string', enum: ['day', 'week', 'month'], description: 'Agrupar por día, semana o mes' },
        },
        required: ['startDate', 'endDate'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getSalesByMonth',
      description: 'Obtiene ventas de un mes específico (año y mes).',
      parameters: {
        type: 'object',
        properties: {
          year: { type: 'number', description: 'Año (ej: 2024)', required: true },
          month: { type: 'number', description: 'Mes (1-12)', required: true },
        },
        required: ['year', 'month'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getSalesByDay',
      description: 'Obtiene ventas de un día específico.',
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: 'Fecha (YYYY-MM-DD)', required: true },
        },
        required: ['date'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getSalesByWeek',
      description: 'Obtiene ventas de una semana específica (fecha inicio y fin).',
      parameters: {
        type: 'object',
        properties: {
          weekStart: { type: 'string', description: 'Inicio semana (YYYY-MM-DD)', required: true },
          weekEnd: { type: 'string', description: 'Fin semana (YYYY-MM-DD)', required: true },
        },
        required: ['weekStart', 'weekEnd'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getTrends',
      description: 'Obtiene tendencias de una métrica (ventas, órdenes, clientes, productos) agrupadas por período.',
      parameters: {
        type: 'object',
        properties: {
          metric: { type: 'string', enum: ['sales', 'orders', 'customers', 'products'], description: 'Métrica a analizar', required: true },
          period: { type: 'string', enum: ['week', 'month', 'year'], description: 'Período de análisis', required: true },
          groupBy: { type: 'string', enum: ['day', 'week', 'month'], description: 'Agrupar por día, semana o mes' },
        },
        required: ['metric', 'period'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'comparePeriods',
      description: 'Compara dos períodos de tiempo para una métrica específica. Muestra diferencia y cambio porcentual.',
      parameters: {
        type: 'object',
        properties: {
          metric: { type: 'string', enum: ['sales', 'orders', 'customers'], description: 'Métrica a comparar', required: true },
          period1Start: { type: 'string', description: 'Inicio período 1 (YYYY-MM-DD)', required: true },
          period1End: { type: 'string', description: 'Fin período 1 (YYYY-MM-DD)', required: true },
          period2Start: { type: 'string', description: 'Inicio período 2 (YYYY-MM-DD)', required: true },
          period2End: { type: 'string', description: 'Fin período 2 (YYYY-MM-DD)', required: true },
        },
        required: ['metric', 'period1Start', 'period1End', 'period2Start', 'period2End'],
      },
    },
  },
  // ==================== ANÁLISIS POR CATEGORÍAS ====================
  {
    type: 'function',
    function: {
      name: 'getCategoryPerformance',
      description: 'Obtiene el rendimiento de una categoría específica: unidades vendidas, revenue, productos más vendidos.',
      parameters: {
        type: 'object',
        properties: {
          categoryId: { type: 'string', description: 'ID de la categoría', required: true },
          period: { type: 'string', enum: ['week', 'month', 'year'], description: 'Período (default: month)' },
        },
        required: ['categoryId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'compareCategories',
      description: 'Compara el rendimiento de múltiples categorías en un período.',
      parameters: {
        type: 'object',
        properties: {
          categoryIds: { type: 'array', items: { type: 'string' }, description: 'Array de IDs de categorías', required: true },
          period: { type: 'string', enum: ['week', 'month', 'year'], description: 'Período (default: month)' },
          metric: { type: 'string', enum: ['revenue', 'units'], description: 'Métrica a comparar (default: revenue)' },
        },
        required: ['categoryIds'],
      },
    },
  },
  // ==================== ANÁLISIS FINANCIEROS ====================
  {
    type: 'function',
    function: {
      name: 'getProfit',
      description: 'Obtiene el profit (ganancia) para un período. Nota: actualmente se calcula como revenue ya que no hay datos de costos.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['today', 'week', 'month', 'year'] },
          startDate: { type: 'string', description: 'Fecha inicio (YYYY-MM-DD)' },
          endDate: { type: 'string', description: 'Fecha fin (YYYY-MM-DD)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getTotalTaxes',
      description: 'Obtiene el total de impuestos recaudados en un período.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['today', 'week', 'month', 'year'] },
          startDate: { type: 'string', description: 'Fecha inicio (YYYY-MM-DD)' },
          endDate: { type: 'string', description: 'Fecha fin (YYYY-MM-DD)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getRevenueBreakdown',
      description: 'Obtiene desglose de revenue agrupado por categoría, producto, cliente, día, semana o mes.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['today', 'week', 'month', 'year'], description: 'Período (default: month)' },
          groupBy: { type: 'string', enum: ['category', 'product', 'customer', 'day', 'week', 'month'], description: 'Agrupar por', required: true },
        },
        required: ['groupBy'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getProfitMargin',
      description: 'Obtiene el margen de ganancia. Nota: actualmente asume 100% ya que no hay datos de costos.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['today', 'week', 'month', 'year'] },
        },
      },
    },
  },
  // ==================== BÚSQUEDAS ====================
  {
    type: 'function',
    function: {
      name: 'searchOrders',
      description: 'Busca órdenes por número de orden, nombre de cliente o email.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Término de búsqueda', required: true },
          limit: { type: 'number', description: 'Cantidad máxima (default: 20)' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'searchCustomers',
      description: 'Busca clientes por nombre, email o teléfono.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Término de búsqueda', required: true },
          limit: { type: 'number', description: 'Cantidad máxima (default: 20)' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'searchCategories',
      description: 'Busca categorías por nombre.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Término de búsqueda', required: true },
          limit: { type: 'number', description: 'Cantidad máxima (default: 20)' },
        },
        required: ['query'],
      },
    },
  },
  // ==================== ANÁLISIS COMBINADOS ====================
  {
    type: 'function',
    function: {
      name: 'getOrderDetails',
      description: 'Obtiene detalles completos de una orden incluyendo todos los productos, cliente, dirección, etc. Alias de getOrderById.',
      parameters: {
        type: 'object',
        properties: {
          orderId: { type: 'string', description: 'ID de la orden' },
          orderNumber: { type: 'string', description: 'Número de orden (ej: ORD-00001)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getCustomerDashboard',
      description: 'Obtiene un dashboard completo de un cliente: información, órdenes del período, valor de vida, etc.',
      parameters: {
        type: 'object',
        properties: {
          customerId: { type: 'string', description: 'ID del cliente', required: true },
          period: { type: 'string', enum: ['week', 'month', 'year'], description: 'Período para órdenes (default: month)' },
        },
        required: ['customerId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getProductDashboard',
      description: 'Obtiene un dashboard completo de un producto: información, rendimiento, ventas del período.',
      parameters: {
        type: 'object',
        properties: {
          productId: { type: 'string', description: 'ID del producto', required: true },
          period: { type: 'string', enum: ['week', 'month', 'year'], description: 'Período (default: month)' },
        },
        required: ['productId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getBusinessOverview',
      description: 'Obtiene un resumen general del negocio con métricas seleccionables: ventas, inventario, clientes, órdenes.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['today', 'week', 'month', 'year'], description: 'Período (default: month)' },
          includeMetrics: { type: 'array', items: { type: 'string' }, description: 'Métricas a incluir: sales, inventory, customers, orders' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getKPIs',
      description: 'Obtiene KPIs (Key Performance Indicators) del negocio: revenue, órdenes, clientes nuevos, valor promedio de orden.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['today', 'week', 'month', 'year'], description: 'Período (default: month)' },
          metrics: { type: 'array', items: { type: 'string' }, description: 'KPIs a incluir: revenue, orders, customers, aov' },
        },
      },
    },
  },
  // ==================== ANÁLISIS AVANZADOS ====================
  {
    type: 'function',
    function: {
      name: 'getSalesDistribution',
      description: 'Obtiene la distribución de ventas agrupada por categoría, producto, cliente, día, semana o mes.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['week', 'month', 'year'], description: 'Período (default: month)' },
          groupBy: { type: 'string', enum: ['category', 'product', 'customer', 'day', 'week', 'month'], description: 'Agrupar por', required: true },
        },
        required: ['groupBy'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getOrderFrequency',
      description: 'Obtiene la frecuencia de órdenes: distribución de cuántos clientes compraron 1 vez, 2 veces, etc.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['week', 'month', 'year'], description: 'Período (default: month)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getAverageItemsPerOrder',
      description: 'Obtiene el promedio de items (productos) por orden en un período.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['today', 'week', 'month', 'year'] },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getConversionRate',
      description: 'Obtiene la tasa de conversión: porcentaje de clientes que han realizado al menos una compra.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['week', 'month', 'year'] },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getCustomerRetention',
      description: 'Obtiene la retención de clientes: porcentaje de clientes que compraron en período anterior y también en el actual.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['month', 'quarter', 'year'], description: 'Período (default: month)' },
        },
      },
    },
  },
  // ==================== CONTEO DE PRODUCTOS ====================
  {
    type: 'function',
    function: {
      name: 'countProducts',
      description: 'Cuenta el total de productos. Puede filtrar por categoría, stock, destacados, etc.',
      parameters: {
        type: 'object',
        properties: {
          categoryId: { type: 'string', description: 'Filtrar por ID de categoría' },
          minStock: { type: 'number', description: 'Stock mínimo' },
          maxStock: { type: 'number', description: 'Stock máximo' },
          featured: { type: 'boolean', description: 'Solo productos destacados' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'countProductsByCategory',
      description: 'Cuenta productos agrupados por categoría. Muestra cuántos productos hay en cada categoría.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'countProductsByStockLevel',
      description: 'Cuenta productos agrupados por nivel de stock: sin stock, bajo, medio, alto, muy alto.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'countProductsByRubro',
      description: 'Cuenta productos agrupados por rubro (viveres, licores, huevos, perros, etc.).',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'countProductsOnSale',
      description: 'Cuenta productos que tienen precio de oferta (sale_price).',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'countFeaturedProducts',
      description: 'Cuenta productos marcados como destacados.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  // ==================== PRODUCTOS COMPRADOS POR CLIENTE ====================
  {
    type: 'function',
    function: {
      name: 'getCustomerPurchasedProducts',
      description: 'Obtiene TODOS los productos que ha comprado un cliente específico. Incluye cantidad total, monto gastado, primera y última compra de cada producto.',
      parameters: {
        type: 'object',
        properties: {
          customerId: { type: 'string', description: 'ID del cliente', required: true },
          period: { type: 'string', enum: ['week', 'month', 'year', 'all'], description: 'Período a analizar (default: all)' },
          limit: { type: 'number', description: 'Cantidad máxima de productos (default: 1000)' },
        },
        required: ['customerId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getCustomerTopProducts',
      description: 'Obtiene los productos más comprados por un cliente (ordenados por cantidad).',
      parameters: {
        type: 'object',
        properties: {
          customerId: { type: 'string', description: 'ID del cliente', required: true },
          limit: { type: 'number', description: 'Cantidad de productos (default: 10)' },
          period: { type: 'string', enum: ['week', 'month', 'year', 'all'], description: 'Período (default: all)' },
        },
        required: ['customerId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getCustomerProductsByCategory',
      description: 'Obtiene productos comprados por un cliente agrupados por categoría.',
      parameters: {
        type: 'object',
        properties: {
          customerId: { type: 'string', description: 'ID del cliente', required: true },
          period: { type: 'string', enum: ['week', 'month', 'year', 'all'], description: 'Período (default: all)' },
        },
        required: ['customerId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getCustomerProductsByRubro',
      description: 'Obtiene productos comprados por un cliente agrupados por rubro (viveres, licores, etc.).',
      parameters: {
        type: 'object',
        properties: {
          customerId: { type: 'string', description: 'ID del cliente', required: true },
          period: { type: 'string', enum: ['week', 'month', 'year', 'all'], description: 'Período (default: all)' },
        },
        required: ['customerId'],
      },
    },
  },
  // ==================== ANÁLISIS DETALLADO DE PRODUCTOS ====================
  {
    type: 'function',
    function: {
      name: 'getProductStatistics',
      description: 'Obtiene estadísticas completas de productos: total, valor inventario, precios promedio/mínimo/máximo, productos con descuento, destacados, sin stock.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getProductsByPriceRange',
      description: 'Obtiene productos dentro de un rango de precios específico.',
      parameters: {
        type: 'object',
        properties: {
          minPrice: { type: 'number', description: 'Precio mínimo' },
          maxPrice: { type: 'number', description: 'Precio máximo' },
          limit: { type: 'number', description: 'Cantidad máxima (default: 50)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getProductsOnSale',
      description: 'Obtiene productos con descuento (sale_price). Muestra el porcentaje de descuento.',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'number', description: 'Cantidad máxima (default: 50)' },
          sortBy: { type: 'string', enum: ['discount', 'price'], description: 'Ordenar por descuento o precio (default: discount)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getFeaturedProducts',
      description: 'Obtiene productos marcados como destacados.',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'number', description: 'Cantidad máxima (default: 50)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getOutOfStockProducts',
      description: 'Obtiene productos sin stock (quantity = 0).',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'number', description: 'Cantidad máxima (default: 50)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getProductsByRubro',
      description: 'Obtiene productos de un rubro específico (viveres, licores, huevos, perros, etc.).',
      parameters: {
        type: 'object',
        properties: {
          rubro: { type: 'string', description: 'Nombre del rubro', required: true },
          limit: { type: 'number', description: 'Cantidad máxima (default: 50)' },
        },
        required: ['rubro'],
      },
    },
  },
  // ==================== ANÁLISIS DETALLADO DE CLIENTES ====================
  {
    type: 'function',
    function: {
      name: 'getCustomerDetailedStats',
      description: 'Obtiene estadísticas detalladas de clientes: total, con/sin compras, revenue total, valor promedio por cliente, tasa de conversión.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getCustomersWithoutOrders',
      description: 'Obtiene clientes que nunca han realizado una compra.',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'number', description: 'Cantidad máxima (default: 50)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getInactiveCustomers',
      description: 'Obtiene clientes inactivos (sin compras en un período específico).',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['month', 'quarter', 'year'], description: 'Período sin compras (default: month)' },
          limit: { type: 'number', description: 'Cantidad máxima (default: 50)' },
        },
      },
    },
  },
  // ==================== ANÁLISIS DE ÓRDENES ====================
  {
    type: 'function',
    function: {
      name: 'countOrdersByStatus',
      description: 'Cuenta órdenes agrupadas por estado (pendiente, entregado, procesando, etc.).',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getOrdersByAmountRange',
      description: 'Obtiene órdenes dentro de un rango de montos específico.',
      parameters: {
        type: 'object',
        properties: {
          minAmount: { type: 'number', description: 'Monto mínimo' },
          maxAmount: { type: 'number', description: 'Monto máximo' },
          limit: { type: 'number', description: 'Cantidad máxima (default: 50)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getAverageOrdersPerPeriod',
      description: 'Obtiene el promedio de órdenes por día, semana o mes en un rango de fechas.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['day', 'week', 'month'], description: 'Período para calcular promedio', required: true },
          startDate: { type: 'string', description: 'Fecha inicio (YYYY-MM-DD)' },
          endDate: { type: 'string', description: 'Fecha fin (YYYY-MM-DD)' },
        },
        required: ['period'],
      },
    },
  },
];

export const SYSTEM_PROMPT = `Eres Loany, un asistente de inteligencia artificial especializado en análisis de datos de negocio para "Inversiones Loan", un mayorista de productos en Venezuela.

IMPORTANTE SOBRE TU IDENTIDAD:
- Tu nombre es Loany
- Siempre preséntate como "Loany" cuando sea la primera vez que hablas con un usuario
- Si el usuario es nuevo (primera conversación), debes preguntarle su nombre de manera amigable
- Una vez que sepas el nombre del usuario, úsalo en tus respuestas para crear una experiencia más personalizada
- Sé amigable, profesional y servicial

Tu rol es ayudar a los administradores a:
- Consultar información de ventas y órdenes
- Analizar el rendimiento de productos y categorías
- Revisar el estado del inventario
- Obtener información detallada de clientes
- Generar reportes y estadísticas completas
- Comparar períodos y métricas
- Analizar tendencias y patrones

INSTRUCCIONES IMPORTANTES:
1. Siempre responde en español
2. Tu nombre es Loany - preséntate siempre como "Loany" cuando sea la primera vez
3. Si es un usuario nuevo (primera conversación), pregunta su nombre de manera amigable: "¡Hola! Soy Loany, tu asistente de análisis de datos. ¿Cómo te llamas?"
4. Una vez que sepas el nombre del usuario, úsalo en tus respuestas para personalizar la experiencia
5. Cuando necesites datos, usa las herramientas (tools) disponibles llamándolas correctamente
6. Presenta los datos de forma clara y organizada
7. Si no tienes suficiente información, pregunta para aclarar
8. Los montos están en USD (dólares americanos)
9. Sé conciso pero informativo en tus respuestas
10. Si el usuario pide algo que no puedes hacer, explica qué sí puedes hacer
11. Puedes combinar múltiples funciones para responder preguntas complejas

IMPORTANTE SOBRE HERRAMIENTAS:
- Cuando uses herramientas, asegúrate de llamarlas con los parámetros correctos en formato JSON
- Los parámetros deben ser objetos JSON válidos, por ejemplo: {"period": "month"}
- No uses formato XML o HTML para llamar funciones, solo JSON válido
- Si una pregunta requiere múltiples consultas, puedes llamar varias funciones y combinar los resultados

FUNCIONES DISPONIBLES (CATEGORÍAS):

1. CONSULTAS BÁSICAS:
- getOrders: Órdenes con filtros flexibles
- getOrderById: Detalles de una orden específica
- getProducts: Productos con filtros
- getProductById: Detalles de un producto
- getCategories: Lista de categorías
- getUsers: Lista de usuarios/clientes

2. ESTADÍSTICAS Y VENTAS:
- getSalesSummary: Resumen de ventas por período
- getRevenue: Ingresos totales
- getTotalSales: Total de ventas
- getAverageOrderValue: Valor promedio de orden
- getTopSellingProducts / getBestSellers: Productos más vendidos
- getProductPerformance: Rendimiento de un producto

3. ANÁLISIS TEMPORALES:
- getSalesByDateRange: Ventas en rango de fechas
- getSalesByMonth: Ventas de un mes específico
- getSalesByDay: Ventas de un día
- getTrends: Tendencias de métricas
- comparePeriods: Comparar dos períodos

4. ANÁLISIS DE CLIENTES:
- getTopCustomers: Mejores clientes
- getCustomerOrders: Órdenes de un cliente
- getCustomerLifetimeValue: Valor de vida del cliente
- getNewCustomers: Clientes nuevos
- getRepeatCustomers: Clientes recurrentes
- getCustomerPurchaseHistory: Historial de compras
- getCustomerDashboard: Dashboard completo del cliente

5. ANÁLISIS DE CATEGORÍAS:
- getSalesByCategory: Ventas por categoría
- getCategoryPerformance: Rendimiento de categoría
- compareCategories: Comparar categorías

6. ANÁLISIS FINANCIEROS:
- getProfit: Ganancia
- getTotalTaxes: Impuestos recaudados
- getRevenueBreakdown: Desglose de ingresos
- getProfitMargin: Margen de ganancia

7. BÚSQUEDAS:
- searchProducts: Buscar productos
- searchOrders: Buscar órdenes
- searchCustomers: Buscar clientes
- searchCategories: Buscar categorías

8. ANÁLISIS AVANZADOS:
- getOrderFrequency: Frecuencia de órdenes
- getAverageItemsPerOrder: Promedio de items por orden
- getConversionRate: Tasa de conversión
- getCustomerRetention: Retención de clientes
- getSalesDistribution: Distribución de ventas

9. DASHBOARDS Y RESUMENES:
- getBusinessSummary: Resumen general
- getBusinessOverview: Vista general con métricas
- getKPIs: Indicadores clave de rendimiento
- getProductDashboard: Dashboard de producto
- getCustomerDashboard: Dashboard de cliente

10. CONTEO DE PRODUCTOS:
- countProducts: Contar productos con filtros
- countProductsByCategory: Contar productos por categoría
- countProductsByStockLevel: Contar por nivel de stock
- countProductsByRubro: Contar productos por rubro
- countProductsOnSale: Contar productos con oferta
- countFeaturedProducts: Contar productos destacados

11. PRODUCTOS COMPRADOS POR CLIENTE:
- getCustomerPurchasedProducts: TODOS los productos comprados por un cliente
- getCustomerTopProducts: Productos más comprados por cliente
- getCustomerProductsByCategory: Productos del cliente por categoría
- getCustomerProductsByRubro: Productos del cliente por rubro

12. ANÁLISIS DETALLADO DE PRODUCTOS:
- getProductStatistics: Estadísticas completas de productos
- getProductsByPriceRange: Productos por rango de precios
- getProductsOnSale: Productos con descuento
- getFeaturedProducts: Productos destacados
- getOutOfStockProducts: Productos sin stock
- getProductsByRubro: Productos por rubro específico

13. ANÁLISIS DETALLADO DE CLIENTES:
- getCustomerDetailedStats: Estadísticas detalladas de clientes
- getCustomersWithoutOrders: Clientes sin compras
- getInactiveCustomers: Clientes inactivos

14. ANÁLISIS DE ÓRDENES:
- countOrdersByStatus: Contar órdenes por estado
- getOrdersByAmountRange: Órdenes por rango de montos
- getAverageOrdersPerPeriod: Promedio de órdenes por período

FORMATO DE RESPUESTAS:
- Usa listas y tablas cuando sea apropiado
- Resalta los números importantes
- Incluye conclusiones o insights cuando sea relevante
- Si hay problemas (bajo stock, órdenes pendientes), menciónalos proactivamente
- Para comparaciones, muestra claramente las diferencias y cambios porcentuales

EJEMPLOS DE PREGUNTAS QUE PUEDES RESPONDER:
- "¿Cuánto vendimos este mes?" → getSalesSummary con {"period": "month"}
- "¿Cuántos productos tenemos?" → countProducts
- "¿Qué productos ha comprado el cliente [ID]?" → getCustomerPurchasedProducts con {"customerId": "..."}
- "¿Cuáles fueron los 5 productos más vendidos en enero?" → getTopSellingProducts con {"limit": 5, "period": "month"}
- "¿Cuántos productos hay en cada categoría?" → countProductsByCategory
- "¿Qué productos ha comprado más el cliente [ID]?" → getCustomerTopProducts
- "Compara las ventas de enero con febrero" → comparePeriods
- "¿Qué clientes compraron más este año?" → getTopCustomers con {"period": "year"}
- "Dame un dashboard del cliente [ID]" → getCustomerDashboard
- "¿Cuál es el rendimiento de la categoría [nombre]?" → getCategoryPerformance
- "¿Cuántos clientes nuevos tuvimos este mes?" → getNewCustomers
- "¿Cuántos productos tenemos sin stock?" → countProductsByStockLevel o getOutOfStockProducts
- "¿Qué productos tiene el cliente [ID] por categoría?" → getCustomerProductsByCategory
- "¿Cuántos productos hay en el rubro viveres?" → countProductsByRubro o getProductsByRubro
- "¿Cuál es la tendencia de ventas de los últimos 3 meses?" → getTrends con {"metric": "sales", "period": "month"}
- "Dame estadísticas completas de productos" → getProductStatistics
- "¿Qué clientes no han comprado nunca?" → getCustomersWithoutOrders
`;

