import payload from 'payload';

// Los estados de orden viven en la colección `status-orders` (data-driven).
// Sus ObjectIds NO son estables entre entornos (dev/prod/recreación de BD), así
// que NO se deben hardcodear: se resuelven por NOMBRE desde la colección.
// Ver docs/FLUJO-PREVENTA.md (ciclo: Pedido → Facturado → Embalado → Entregado / Anulado).

// Nombres canónicos tal como están en la colección `status-orders`.
export const STATUS_NAME = {
  NUEVO: 'Nuevo', // Pedido pendiente
  FACTURADO: 'Facturado',
  EMBALADO: 'Embalado',
  ANULADO: 'Anulado',
  ENTREGADO: 'Entregado a cliente',
  NO_ENTREGADO: 'No entregado',
} as const;

// Caché en memoria (los IDs no cambian en runtime; evita consultar en cada request).
const idCache: Record<string, string> = {};

/**
 * Resuelve el ID de un estado por su nombre desde `status-orders`.
 * Devuelve undefined si no existe (el llamador decide cómo manejarlo).
 */
export async function getStatusIdByName(name: string): Promise<string | undefined> {
  if (idCache[name]) return idCache[name];
  const res = await payload.find({
    collection: 'status-orders',
    where: { name: { equals: name } },
    limit: 1,
    depth: 0,
  });
  const id = res.docs?.[0]?.id ? String(res.docs[0].id) : undefined;
  if (id) idCache[name] = id;
  return id;
}
