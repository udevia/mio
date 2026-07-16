import { Router } from 'express';
import payload from 'payload';

const cxpReportsRouter = Router();

/**
 * Endpoint para obtener el Estado de Cuenta de un Proveedor
 * Combina Facturas (Cargos) con Pagos, Retenciones y Notas de Crédito (Abonos)
 */
cxpReportsRouter.get('/statement-of-account/:supplierId', async (req, res) => {
  const { supplierId } = req.params;
  const { startDate, endDate } = req.query;

  try {
    const queryOptions: any = {
      supplier: supplierId,
    };

    if (startDate || endDate) {
      queryOptions.date = {};
      if (startDate) queryOptions.date.greater_than_equal = startDate;
      if (endDate) queryOptions.date.less_than_equal = endDate;
    }

    // 1. Obtener Facturas de Compra (Cargos)
    const purchases = await payload.find({
      collection: 'compras',
      where: {
        ...queryOptions,
        status: { equals: 'completed' },
      },
      limit: 1000,
    });

    // 2. Obtener Pagos (Abonos)
    const payments = await payload.find({
      collection: 'pagos-compras',
      where: queryOptions,
      limit: 1000,
    });

    // 3. Obtener Retenciones (Abonos)
    const retentions = await payload.find({
      collection: 'retenciones-compras',
      where: queryOptions,
      limit: 1000,
    });

    // 4. Obtener Notas de Crédito (Abolnos)
    const creditNotes = await payload.find({
      collection: 'notas-credito-proveedores',
      where: queryOptions,
      limit: 1000,
    });

    // 5. Unificar en una sola lista cronológica
    let transactions: any[] = [];

    // Mapear Compras
    purchases.docs.forEach((doc: any) => {
      transactions.push({
        id: doc.id,
        date: doc.date || doc.issueDate,
        description: `Factura: ${doc.invoiceNumber}`,
        reference: doc.invoiceNumber,
        type: 'cargo',
        amount: doc.totalAmount,
      });
    });

    // Mapear Pagos
    payments.docs.forEach((doc: any) => {
      transactions.push({
        id: doc.id,
        date: doc.date,
        description: `Pago: ${doc.notes || 'Abono a cuenta'}`,
        reference: doc.id,
        type: 'abono',
        amount: doc.totalAmountBase,
      });
    });

    // Mapear Retenciones
    retentions.docs.forEach((doc: any) => {
      transactions.push({
        id: doc.id,
        date: doc.date,
        description: `Retención de IVA (75%)`,
        reference: doc.id,
        type: 'abono',
        amount: doc.amount,
      });
    });

    // Mapear Notas de Crédito
    creditNotes.docs.forEach((doc: any) => {
      transactions.push({
        id: doc.id,
        date: doc.date,
        description: `Nota de Crédito: ${doc.type === 'return' ? 'Devolución' : 'Descuento'}`,
        reference: doc.id,
        type: 'abono',
        amount: doc.amount,
      });
    });

    // 6. Ordenar por fecha cronológicamente
    transactions.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    // 7. Calcular Saldo Acumulado (Running Balance)
    let runningBalance = 0;
    const finalTransactions = transactions.map(t => {
      if (t.type === 'cargo') {
        runningBalance += t.amount;
      } else {
        runningBalance -= t.amount;
      }
      return {
        ...t,
        runningBalance: Number(runningBalance.toFixed(2)),
      };
    });

    return res.json({
      success: true,
      totalTransactions: finalTransactions.length,
      finalBalance: Number(runningBalance.toFixed(2)),
      docs: finalTransactions,
    });

  } catch (err: any) {
    console.error('[CxP Reports] Error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * Endpoint para Análisis de Vencimiento (Aging Analysis)
 * Obtiene todas las CxP pendientes y las agrupa por proveedor con días de mora/vencimiento
 */
cxpReportsRouter.get('/aging-analysis', async (req, res) => {
  try {
    const user = (req as any).user;
    if (!user) return res.status(401).json({ error: 'No autorizado' });

    // 1. Buscar todas las CxP que no estén pagadas ni anuladas
    const pendingCxP = await payload.find({
      collection: 'cxp',
      where: {
        status: { in: ['open', 'partial'] },
        pendingBalance: { greater_than: 0 },
      },
      limit: 2000,
      depth: 1, // Para obtener la info del proveedor
    });

    const now = new Date();
    now.setHours(0, 0, 0, 0);

    // 2. Procesar y calcular Aging
    const reportData = pendingCxP.docs.map((doc: any) => {
      const dueDate = doc.dueDate ? new Date(doc.dueDate) : null;
      let daysDiff = 0;
      let agingStatus = 'no_date';

      if (dueDate) {
        dueDate.setHours(0, 0, 0, 0);
        const timeDiff = dueDate.getTime() - now.getTime();
        daysDiff = Math.ceil(timeDiff / (1000 * 3600 * 24));
        
        if (daysDiff < 0) {
          agingStatus = 'overdue'; // Vencida (Negativo)
        } else if (daysDiff === 0) {
          agingStatus = 'due_today';
        } else {
          agingStatus = 'pending'; // Por vencer
        }
      }

      return {
        id: doc.id,
        supplierId: doc.supplier?.id,
        supplierName: doc.supplier?.name || 'Proveedor Desconocido',
        rif: doc.supplier?.rif || '',
        invoice: doc.purchase?.invoiceNumber || 'S/N',
        issueDate: doc.issueDate,
        dueDate: doc.dueDate,
        totalAmount: doc.totalAmount,
        pendingBalance: doc.pendingBalance,
        daysDiff, // Negativo = Días de atraso, Positivo = Días por vencer
        agingStatus,
      };
    });

    // 3. Agrupar por Proveedor para el resumen
    const groupedBySupplier: any = {};
    reportData.forEach(item => {
      if (!groupedBySupplier[item.supplierId]) {
        groupedBySupplier[item.supplierId] = {
          supplierName: item.supplierName,
          rif: item.rif,
          totalPending: 0,
          invoiceCount: 0,
          oldestInvoiceDays: 0,
          items: [],
        };
      }
      groupedBySupplier[item.supplierId].totalPending += item.pendingBalance;
      groupedBySupplier[item.supplierId].invoiceCount += 1;
      groupedBySupplier[item.supplierId].items.push(item);
      
      // Encontrar la factura más antigua (menor daysDiff)
      if (item.daysDiff < groupedBySupplier[item.supplierId].oldestInvoiceDays) {
        groupedBySupplier[item.supplierId].oldestInvoiceDays = item.daysDiff;
      }
    });

    // Convertir objeto agrupado a array para el frontend
    const supplierSummary = Object.values(groupedBySupplier).sort((a: any, b: any) => b.totalPending - a.totalPending);

    return res.json({
      success: true,
      summary: supplierSummary,
      details: reportData.sort((a, b) => a.daysDiff - b.daysDiff), // Ordenado por más vencido primero por defecto
    });

  } catch (err: any) {
    console.error('[CxP Aging] Error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

export default cxpReportsRouter;
