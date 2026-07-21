import { Router } from 'express';
import payload from 'payload';
import { getStatusIdByName, STATUS_NAME } from '../constants/order-status';

// Endpoint de PRE-VENTA (venta en calle). Crea un "pedido" a nombre del cliente,
// SIN pago y SIN descontar stock (eso ocurre al facturar). Flujo independiente del
// checkout de tienda. Ver docs/FLUJO-PREVENTA.md.

const pedidosRouter = Router();

pedidosRouter.post('/', async (req: any, res) => {
  try {
    const user = req.user;
    if (!user || (user.collection !== 'vendedores' && user.collection !== 'admins')) {
      return res.status(403).json({
        error: 'No autorizado',
        message: 'Solo vendedores o administradores pueden crear pedidos.',
      });
    }

    const {
      idempotencyKey,
      user: clienteId,
      products,
      total,
      address,
      invoice,
      vendedorId,
      vendedorCodigo,
      exchange,
      notes,
    } = req.body;

    if (!products || !Array.isArray(products) || products.length === 0) {
      return res.status(400).json({ error: 'El pedido no tiene productos.' });
    }
    // Idempotencia obligatoria: sin key no hay red contra duplicados (#7).
    if (!idempotencyKey || typeof idempotencyKey !== 'string') {
      return res.status(400).json({ error: 'Falta la clave de idempotencia del pedido.' });
    }
    // Comprador obligatorio: evita pedidos huérfanos (#6).
    if (!clienteId) {
      return res.status(400).json({ error: 'El pedido debe tener un cliente.' });
    }
    // Cantidades y total válidos: evita pedidos basura / total negativo (#9).
    for (const it of products) {
      if (!(Number(it?.quantity) > 0)) {
        return res.status(400).json({ error: 'Todas las cantidades deben ser mayores a 0.' });
      }
    }
    if (!(Number(total) > 0)) {
      return res.status(400).json({ error: 'El total del pedido debe ser mayor a 0.' });
    }

    // Idempotencia: si ya existe un pedido con este key, devolver el existente
    // (reintento / reenvío offline) en vez de duplicar.
    const existing = await payload.find({
      collection: 'ordenes',
      where: { idempotencyKey: { equals: idempotencyKey } },
      limit: 1,
      depth: 0,
    });
    if (existing.docs.length > 0) {
      console.log(`[Pedidos] Idempotencia: pedido ya existía para key ${idempotencyKey}`);
      return res.status(200).json({ doc: existing.docs[0], deduped: true });
    }

    // #1: exchange es required en Orders. Si el front no lo manda (p.ej. sin tasa
    // a mano / offline), resolver la tasa activa como fallback para no bloquear.
    let exchangeId = exchange;
    if (!exchangeId) {
      const ex = await payload.find({
        collection: 'exchange',
        where: { is_active: { equals: true } },
        limit: 1,
        depth: 0,
      });
      exchangeId = ex.docs?.[0]?.id;
      if (!exchangeId) {
        return res.status(400).json({ error: 'No hay tasa de cambio activa configurada.' });
      }
    }

    const statusNuevo = await getStatusIdByName(STATUS_NAME.NUEVO);
    if (!statusNuevo) {
      return res.status(500).json({ error: 'No existe el estado "Nuevo" en el sistema.' });
    }

    // req se pasa para conservar req.user (el beforeChange asigna createdBy=vendedor)
    const doc = await payload.create({
      collection: 'ordenes',
      req,
      data: {
        esPreventa: true,
        status: statusNuevo,
        user: clienteId,
        products,
        total: String(total), // ya validado > 0 arriba
        address,
        invoice,
        vendedorId,
        vendedorCodigo,
        exchange: exchangeId,
        notes,
        idempotencyKey,
      },
    });

    console.log(`[Pedidos] Pedido pre-venta creado: ${doc.number || doc.id} (vendedor ${vendedorCodigo || user.id})`);
    return res.status(201).json({ doc });
  } catch (e: any) {
    // Race condition (#2): el índice único de idempotencyKey rechazó un create
    // concurrente. Devolver el pedido existente en vez de error/duplicado.
    const dup = e?.code === 11000 || /duplicate key|E11000/i.test(e?.message || '');
    if (dup && req.body?.idempotencyKey) {
      try {
        const existing = await payload.find({
          collection: 'ordenes',
          where: { idempotencyKey: { equals: req.body.idempotencyKey } },
          limit: 1,
          depth: 0,
        });
        if (existing.docs.length > 0) {
          return res.status(200).json({ doc: existing.docs[0], deduped: true });
        }
      } catch (_) {}
    }
    console.error('[Pedidos] Error creando pedido:', e);
    return res.status(500).json({ error: e.message || 'Error creando el pedido.' });
  }
});

export default pedidosRouter;
