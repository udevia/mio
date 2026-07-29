import { Field } from 'payload/types';
import { APIError } from 'payload/errors';

// Utilidades compartidas para documentos que aplican inventario (Receptions,
// InventoryAdjustments, InternalTransfers, Purchases): idempotencia por flag
// persistido + ciclo de anulación con contra-asientos. Sin transacciones Mongo,
// el flag reclamado con findOneAndUpdate atómico es lo que impide que un mismo
// documento aplique (o revierta) inventario dos veces.

export const inventoryIntegrityFields: Field[] = [
  {
    name: 'inventoryProcessedAt',
    type: 'date',
    label: 'Inventario aplicado el',
    access: { update: () => false },
    admin: {
      readOnly: true,
      position: 'sidebar',
      condition: (data) => Boolean(data?.inventoryProcessedAt),
    },
  },
  {
    name: 'inventoryRevertedAt',
    type: 'date',
    label: 'Inventario revertido el',
    access: { update: () => false },
    admin: {
      readOnly: true,
      position: 'sidebar',
      condition: (data) => Boolean(data?.inventoryRevertedAt),
    },
  },
];

const model = (req: any, slug: string) => (req.payload as any).collections[slug].Model;

// Reclama el derecho de APLICAR inventario exactamente una vez.
// null matchea también documentos donde el campo aún no existe.
export async function claimInventoryProcessing(req: any, slug: string, id: any): Promise<boolean> {
  const claimed = await model(req, slug).findOneAndUpdate(
    { _id: id, inventoryProcessedAt: null },
    { $set: { inventoryProcessedAt: new Date() } }
  );
  return Boolean(claimed);
}

// Libera el lock tras un fallo (para que el reintento sea posible una vez compensado).
export async function releaseInventoryProcessing(req: any, slug: string, id: any): Promise<void> {
  try {
    await model(req, slug).updateOne({ _id: id }, { $set: { inventoryProcessedAt: null } });
  } catch (err) {
    console.error(`[Inventario] CRÍTICO: no se pudo liberar el lock de aplicación de ${slug} ${id}:`, err);
  }
}

// Reclama el derecho de REVERTIR inventario exactamente una vez.
export async function claimInventoryReversal(req: any, slug: string, id: any): Promise<boolean> {
  const claimed = await model(req, slug).findOneAndUpdate(
    { _id: id, inventoryRevertedAt: null },
    { $set: { inventoryRevertedAt: new Date() } }
  );
  return Boolean(claimed);
}

export async function releaseInventoryReversal(req: any, slug: string, id: any): Promise<void> {
  try {
    await model(req, slug).updateOne({ _id: id }, { $set: { inventoryRevertedAt: null } });
  } catch (err) {
    console.error(`[Inventario] CRÍTICO: no se pudo liberar el lock de reversión de ${slug} ${id}:`, err);
  }
}

// Restaura el status con el Model crudo (sin hooks). Payload commitea el nuevo
// status ANTES de que corra el afterChange; si la reversión falla a mitad, el
// documento quedaría en 'cancelled' pero con el inventario a medio revertir y
// congelado por el ciclo de vida. Devolverlo a su estado previo (normalmente
// 'completed') deja el documento consistente y reintentable.
export async function restoreStatusRaw(req: any, slug: string, id: any, status: string): Promise<void> {
  try {
    await model(req, slug).updateOne({ _id: id }, { $set: { status } });
  } catch (err) {
    console.error(`[Inventario] CRÍTICO: no se pudo restaurar el status de ${slug} ${id} a '${status}':`, err);
  }
}

// Guard de beforeChange para documentos con ciclo draft → completed → cancelled.
// - Nunca se vuelve a 'draft' desde 'completed' (protege también documentos legacy
//   completados antes de que existiera el flag).
// - Un documento cancelado queda congelado.
// - Solo se puede cancelar lo que está completado (un borrador se elimina, no se anula).
// - Con inventario aplicado, los ítems no se tocan (serializados con `serializeItem`).
export function assertDocumentLifecycle(opts: {
  data: any;
  originalDoc: any;
  operation: string;
  serializeItem?: (item: any) => string;
  frozenFields?: string[];
}): void {
  const { data, originalDoc, operation, serializeItem, frozenFields = [] } = opts;
  if (operation !== 'update' || !originalDoc) return;

  if (originalDoc.status === 'cancelled') {
    throw reglaNegocio('Documento anulado: no admite más cambios.');
  }
  if (originalDoc.status === 'completed' && data.status === 'draft') {
    throw reglaNegocio('Este documento ya aplicó inventario; no puede volver a Borrador. Use "Cancelado" para revertirlo.');
  }
  if (data.status === 'cancelled' && originalDoc.status !== 'completed') {
    throw reglaNegocio('Solo se puede anular un documento Completado. Un borrador se elimina directamente.');
  }

  const processed = Boolean(originalDoc.inventoryProcessedAt) || originalDoc.status === 'completed';
  if (!processed) return;

  if (serializeItem && data.items) {
    const before = (originalDoc.items || []).map(serializeItem).join('|');
    const after = (data.items || []).map(serializeItem).join('|');
    if (before !== after) {
      throw reglaNegocio('No se pueden modificar los ítems o cantidades de un documento que ya aplicó inventario.');
    }
  }
  for (const field of frozenFields) {
    if (data[field] !== undefined && data[field] !== originalDoc[field]) {
      throw reglaNegocio(`No se puede modificar "${field}" de un documento que ya aplicó inventario.`);
    }
  }
}

// Guard de beforeDelete: un documento con inventario aplicado y no revertido no se
// elimina (borrarlo dejaría stock fantasma sin documento origen). Anular primero.
export async function assertDeletableInventoryDoc(req: any, slug: string, id: any, label: string): Promise<void> {
  const doc = await model(req, slug).findById(id);
  if (!doc) return;
  const processed = Boolean(doc.inventoryProcessedAt) || doc.status === 'completed';
  if (processed && !doc.inventoryRevertedAt) {
    throw reglaNegocio(`No se puede eliminar ${label} con inventario aplicado. Anúlelo (Cancelado) para revertir el stock y conservar la trazabilidad.`);
  }
}

// Extrae el id de una relación que puede venir poblada u plana.
export const relId = (ref: any): any => (typeof ref === 'object' && ref !== null ? ref.id || ref._id : ref);

// Mensaje de error de un movimiento de inventario que falló, para el operador.
// Los errores que vienen del motor (stock insuficiente, decimales no permitidos) YA
// nombran el producto y el almacén; prefijarles el ObjectId los repetía y los volvía
// ilegibles ("...del producto 654a8f...: ...del producto 'VINAGRE HEINZ 500ML'").
// El id sigue quedando en el console.error de cada colección, que es donde sirve.
export function inventoryErrorMessage(err: any, productId: any, productName?: string): string {
  const causa = String(err?.message || '').trim();
  if (causa) return causa;
  const ref = productName ? `"${productName}"` : String(productId);
  return `No se pudo aplicar el movimiento de inventario del producto ${ref}: causa desconocida.`;
}

// ========== Status HTTP de los errores de negocio ==========
// Payload deriva el status de `err.status` (express/middleware/errorHandler:
// `let status = err.status || 500`). Un `throw new Error` pelado no lo trae, así que
// una cantidad negativa o un stock insuficiente salían como 500 — un error del cliente
// reportado como falla del servidor, que además ensucia el monitoreo.
// `reglaNegocio` marca 400: lo que el usuario puede corregir reenviando otros datos.
export function reglaNegocio(mensaje: string): APIError {
  return new APIError(mensaje, 400);
}

// Para los envoltorios de compensación/rollback: el status lo hereda la CAUSA. Si adentro
// hubo una regla de negocio (400) el error sigue siendo del cliente; si fue una falla
// inesperada (sin status) queda en 500, que es lo que debe alertar en monitoreo.
export function envolver(mensaje: string, causa: any): APIError {
  return new APIError(mensaje, Number(causa?.status) || 500);
}
