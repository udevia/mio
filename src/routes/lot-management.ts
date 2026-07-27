import express from 'express';
import payload from 'payload';
import { logAudit } from '../hooks/audit';

const router = express.Router();

// Defensa en profundidad: el server monta este router con requirePermission
// ("inventory","update"), pero si alguien lo montara sin ese gate, ningún
// anónimo debe poder mutar lotes.
router.use((req: any, res, next) => {
  if (!req.user) {
    return res.status(403).json({ error: 'Acceso denegado.' });
  }
  return next();
});

// GET /api/lot-management/product/:id
// Obtiene todos los lotes de un producto específico
router.get('/product/:id', async (req: any, res) => {
  try {
    const { id } = req.params;
    const lots = await payload.find({
      collection: 'inventory-lots',
      where: {
        product: { equals: id }
      },
      sort: 'expiryDate',
      limit: 100
    });
    res.json({ lots: lots.docs });
  } catch (error) {
    res.status(500).json({ error: 'Error al buscar lotes.' });
  }
});

// POST /api/lot-management/update-lot
// Actualiza datos básicos de un lote (Número o Vencimiento)
router.post('/update-lot', async (req: any, res) => {
  try {
    const { lotId, lotNumber, expiryDate } = req.body;
    const updated = await payload.update({
      collection: 'inventory-lots',
      id: lotId,
      data: {
        lotNumber,
        expiryDate: expiryDate ? new Date(expiryDate).toISOString() : null
      }
    });
    res.json({ success: true, lot: updated });
  } catch (error) {
    res.status(500).json({ error: 'Error al actualizar lote.' });
  }
});

// POST /api/lot-management/split-lot
// Fracciona un lote en dos (ej: de "INICIAL" a uno real)
router.post('/split-lot', async (req: any, res) => {
  try {
    const { sourceLotId, newLotNumber, newExpiryDate, quantity } = req.body;
    const qtyToMove = Number(quantity);

    if (!qtyToMove || qtyToMove <= 0) {
      return res.status(400).json({ error: 'La cantidad a mover debe ser mayor a 0.' });
    }

    const lotsModel = (payload as any).collections['inventory-lots'].Model;

    // Necesario para heredar product/warehouse en el destino
    const sourceLot = await payload.findByID({
      collection: 'inventory-lots',
      id: sourceLotId,
      depth: 0
    });
    if (!sourceLot) {
      return res.status(400).json({ error: 'Lote de origen no encontrado.' });
    }

    // 1. Descontar del origen con decremento condicional atómico. El patrón anterior
    //    (leer saldo y escribir el valor absoluto) perdía actualizaciones concurrentes:
    //    dos splits simultáneos se pisaban entre sí.
    const decremented = await lotsModel.findOneAndUpdate(
      { _id: sourceLotId, quantity: { $gte: qtyToMove } },
      { $inc: { quantity: -qtyToMove } }
    );
    if (!decremented) {
      return res.status(400).json({ error: 'Saldo insuficiente en el lote de origen.' });
    }

    // 2. Crear o Incrementar el destino
    const lotDest = await lotsModel.findOneAndUpdate(
      { 
        product: sourceLot.product, 
        lotNumber: newLotNumber, 
        warehouse: sourceLot.warehouse 
      },
      { 
        $inc: { quantity: qtyToMove },
        $set: { expiryDate: newExpiryDate ? new Date(newExpiryDate) : undefined, updatedAt: new Date() },
        $setOnInsert: { createdAt: new Date(), isInitial: false }
      },
      { new: true, upsert: true, useFindAndModify: false }
    );

    // Auditoría: fraccionamiento de lote (escritura Mongo cruda, bypass de hooks)
    logAudit({
      collectionSlug: 'inventory-lots',
      docId: lotDest?._id ? String(lotDest._id) : undefined,
      operation: 'update',
      req,
      changes: { quantity: { before: (Number(lotDest?.quantity) || 0) - qtyToMove, after: Number(lotDest?.quantity) || 0 }, lotNumber: { after: newLotNumber } },
      sourceOverride: 'raw_mongo',
    });

    res.json({ success: true, sourceLotId, newLot: lotDest });
  } catch (error) {
    console.error('Error al fraccionar lote:', error);
    res.status(500).json({ error: 'Error interno al fraccionar el lote.' });
  }
});

export default router;
