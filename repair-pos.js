const { MongoClient, ObjectId } = require('mongodb');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

async function repairPOs() {
  let uri = process.env.MONGODB_URI;
  if (!uri) return console.error('No MONGODB_URI found in .env');
  uri = uri.replace('127.0.0.1', '15.235.48.232');

  const client = new MongoClient(uri);

  try {
    await client.connect();
    const db = client.db();
    
    console.log('--- Iniciando Reparación Histórica de Recepciones y Órdenes ---');

    const receptionsColl = db.collection('receptions');
    const posColl = db.collection('purchase-orders');

    // Mapeo temporal de cuanto se ha recibido por PO => Producto
    // Ejemplo: poTotals["60d..."][ "5f..." ] = 40
    const poTotals = {};

    console.log('[1/3] Limpiando o estabilizando Recepciones antiguas...');
    const allReceptions = await receptionsColl.find({ status: 'completed' }).toArray();
    let updatedReceptions = 0;

    for (const rec of allReceptions) {
        let changed = false;
        
        // 1. Convertir purchaseOrder viejo (que era single) a Array si no lo es
        let poArray = [];
        if (rec.purchaseOrder) {
            if (!Array.isArray(rec.purchaseOrder)) {
                poArray = [rec.purchaseOrder];
                rec.purchaseOrder = poArray;
                changed = true;
            } else {
                poArray = rec.purchaseOrder;
            }
        }
        
        // Tomamos la primera O.C. como principal para facturas antiguas
        const mainPoId = poArray.length > 0 ? poArray[0].toString() : null;

        if (rec.items && Array.isArray(rec.items)) {
            for (let i = 0; i < rec.items.length; i++) {
                const item = rec.items[i];
                // Si la fila no sabe de donde vino, le asignamos la PO raíz
                if (!item.sourcePurchaseOrder && mainPoId) {
                    item.sourcePurchaseOrder = new ObjectId(mainPoId);
                    changed = true;
                }

                // Sumamos matemáticamente para el siguiente proceso
                const poRefId = item.sourcePurchaseOrder ? item.sourcePurchaseOrder.toString() : null;
                const prodRefId = item.product ? item.product.toString() : null;
                const qtyRcvd = Number(item.quantityReceived) || 0;

                if (poRefId && prodRefId && qtyRcvd > 0) {
                    if (!poTotals[poRefId]) poTotals[poRefId] = {};
                    poTotals[poRefId][prodRefId] = (poTotals[poRefId][prodRefId] || 0) + qtyRcvd;
                }
            }
        }

        if (changed) {
            await receptionsColl.updateOne(
                { _id: rec._id },
                { $set: { 
                    purchaseOrder: rec.purchaseOrder, 
                    items: rec.items 
                }}
            );
            updatedReceptions++;
        }
    }
    console.log(`> Recepciones migradas: ${updatedReceptions}`);

    console.log('[2/3] Reseteando Órdenes de Compra y aplicando recepciones...');
    const allPOs = await posColl.find({}).toArray();
    let updatedPOs = 0;

    for (const po of allPOs) {
        const poIdStr = po._id.toString();
        const receivedData = poTotals[poIdStr] || {};
        
        let poChanged = false;
        let totalExpectedAll = 0;
        let totalPendingAll = 0;

        if (po.items && Array.isArray(po.items)) {
            for (let i = 0; i < po.items.length; i++) {
                const poItem = po.items[i];
                const prodRefId = poItem.product ? poItem.product.toString() : null;
                
                const originalQty = Number(poItem.quantity) || 0;
                const rcvdQty = prodRefId ? (receivedData[prodRefId] || 0) : 0;
                const pendQty = Math.max(0, originalQty - rcvdQty);
                
                if (poItem.receivedQuantity !== rcvdQty || poItem.pendingQuantity !== pendQty) {
                    poItem.receivedQuantity = rcvdQty;
                    poItem.pendingQuantity = pendQty;
                    poChanged = true;
                }
                
                totalExpectedAll += originalQty;
                totalPendingAll += pendQty;
            }
        }

        // Determinar status (Ignorar si ya está cancelada)
        let newStatus = po.status;
        if (newStatus !== 'cancelled') {
            if (totalPendingAll <= 0) {
                newStatus = 'completed';
            } else if (totalPendingAll < totalExpectedAll) {
                newStatus = 'partial';
            } else if (newStatus === 'completed' && totalPendingAll > 0) {
                // Anomaly: Was completed but has pending? Fix to partial.
                newStatus = 'partial';
            }
            if (newStatus !== po.status) poChanged = true;
        }

        if (poChanged) {
            const hist = po.modificationHistory || [];
            hist.push({
                date: new Date().toISOString(),
                user: 'Sistema Automático',
                reason: 'Recálculo Inteligente de Recepciones Históricas (Migración Multi-Orden)'
            });

            await posColl.updateOne(
                { _id: po._id },
                { $set: { 
                    items: po.items, 
                    status: newStatus,
                    modificationHistory: hist
                }}
            );
            updatedPOs++;
        }
    }
    
    console.log(`> Órdenes reparadas: ${updatedPOs}`);
    console.log('[3/3] ¡Proceso Completado con Éxito!');

  } catch (err) {
    console.error('Error durante la reparación:', err);
  } finally {
    await client.close();
  }
}

repairPOs();
