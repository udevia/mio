// Numeración atómica de documentos. Reemplaza el patrón "buscar la última + 1"
// (read-modify-write) que colisiona bajo concurrencia: N creaciones simultáneas leen
// el mismo último número, calculan el mismo siguiente y todas menos una fallan por
// índice único. Aquí el $inc sobre un único documento de la colección `counters` es
// atómico y serializado por Mongo, así que cada llamada recibe un número distinto.
//
// Modelo replicable: una clave por tipo de documento ('ordenes', 'purchase-orders'...).

const countersModel = (payload: any) => payload.collections['counters'].Model;

// Devuelve el siguiente número formateado, p.ej. nextSequence(p,'ordenes',{prefix:'ORD',pad:5}) → "ORD-00043".
// Requiere que la secuencia haya sido sembrada (seedSequence) al arrancar, para no
// reiniciar en 1 y chocar con los documentos existentes.
export async function nextSequence(
  payload: any,
  key: string,
  opts: { prefix: string; pad: number }
): Promise<string> {
  const doc = await countersModel(payload).findOneAndUpdate(
    { name: key },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, useFindAndModify: false }
  );
  return `${opts.prefix}-${String(doc.seq).padStart(opts.pad, '0')}`;
}

// Siembra/eleva el contador al máximo número ya existente en la colección origen.
// Idempotente (usa $max): correrlo en cada arranque nunca baja el contador ni pisa
// una secuencia que ya avanzó en operación normal. Parsea el número tras el prefijo
// vía aggregation ($toInt del último segmento tras '-'), robusto ante el padding.
export async function seedSequence(
  payload: any,
  key: string,
  sourceCollection: string,
  field: string
): Promise<number> {
  const srcModel = payload.collections[sourceCollection].Model;
  const agg = await srcModel.aggregate([
    { $match: { [field]: { $type: 'string', $regex: /-\d+$/ } } },
    { $project: { v: { $toInt: { $arrayElemAt: [{ $split: [`$${field}`, '-'] }, -1] } } } },
    { $group: { _id: null, max: { $max: '$v' } } },
  ]);
  const maxFound = Number(agg?.[0]?.max) || 0;
  await countersModel(payload).updateOne(
    { name: key },
    { $max: { seq: maxFound }, $setOnInsert: { name: key } },
    { upsert: true, useFindAndModify: false }
  );
  return maxFound;
}
