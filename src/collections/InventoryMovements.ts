import { CollectionConfig } from 'payload/types';
import { crudAccess, loggedInOrCan} from '../access';
import { reglaNegocio } from './inventory-doc-integrity';

// Función helper para recalcular y persistir en base de datos todos los combos que contienen un producto específico
const recalculateCombosContainingProduct = async (productId: string, req: any) => {
  try {
    const productModel = (req.payload as any).collections['productos'].Model;
    
    // Buscar todos los combos activos que contienen este producto como componente
    const combos = await productModel.find({
      isCombo: true,
      'comboProducts.product': productId,
    });

    if (combos.length > 0) {
      console.log(`[Kardex] Se encontraron ${combos.length} combos vinculados a la modificacion del producto ${productId}. Recalculando...`);
    }

    for (const combo of combos) {
      let minStock = Infinity;
      let minReception = Infinity;
      let minShowroom = Infinity;
      let minDamaged = Infinity;
      let totalCost = 0;

      for (const item of combo.comboProducts) {
        const compId = item.product.toString();
        
        // Obtener el stock fresco de la base de datos de cada componente
        const comp = await productModel.findById(compId);

        if (comp) {
          const reqQty = Number(item.quantity) || 1;
          
          const mainAvailable = Math.floor((Number(comp.stockMain) || 0) / reqQty);
          if (mainAvailable < minStock) minStock = mainAvailable;

          const recAvailable = Math.floor((Number(comp.stockReception) || 0) / reqQty);
          if (recAvailable < minReception) minReception = recAvailable;

          const showAvailable = Math.floor((Number(comp.stockShowroom) || 0) / reqQty);
          if (showAvailable < minShowroom) minShowroom = showAvailable;

          const dmgAvailable = Math.floor((Number(comp.stockDamaged) || 0) / reqQty);
          if (dmgAvailable < minDamaged) minDamaged = dmgAvailable;

          totalCost += (Number(comp.lastPurchaseCost) || 0) * reqQty;
        }
      }

      const stockMain = minStock === Infinity ? 0 : minStock;
      const stockReception = minReception === Infinity ? 0 : minReception;
      const stockShowroom = minShowroom === Infinity ? 0 : minShowroom;
      const stockDamaged = minDamaged === Infinity ? 0 : minDamaged;
      const quantity = stockMain + stockReception + stockShowroom + stockDamaged;
      
      const profitMargin = totalCost > 0 && combo.price > 0 
        ? Math.round(((combo.price - totalCost) / totalCost) * 100 * 100) / 100 
        : combo.profitMargin;

      // Actualizar físicamente el combo en MongoDB
      await productModel.updateOne(
        { _id: combo._id },
        {
          $set: {
            stockMain,
            stockReception,
            stockShowroom,
            stockDamaged,
            quantity,
            lastPurchaseCost: totalCost,
            profitMargin,
          }
        }
      );
      console.log(`[Kardex] Combo sincronizado en MongoDB: '${combo.title}' -> Stock Sala: ${stockMain}, Costo Consolidado: $${totalCost}`);
    }
  } catch (err) {
    console.error('Error al sincronizar virtualmente el stock de los combos:', err);
  }
};
const InventoryMovements: CollectionConfig = {
  slug: 'inventory-movements',
  labels: {
    singular: 'Movimiento de Inventario',
    plural: 'Kardex (Movimientos)',
  },
  admin: {
    useAsTitle: 'concept',
    defaultColumns: ['sequenceNumber', 'createdAt', 'product', 'type', 'concept', 'quantity'],
  },
  defaultSort: '-sequenceNumber',
  // Ledger inmutable: solo lectura para autenticados; nunca escritura manual.
  access: crudAccess('inventory', {
    read: loggedInOrCan("inventory"),
    create: () => false,
    update: () => false,
    delete: () => false,
  }),
  hooks: {
    beforeChange: [
      async ({ data, operation, req }) => {
        if (operation === 'create') {
          // Si no hay usuario especificado, tomar el de la sesión
          if (!data.user && req.user) {
            data.user = {
              relationTo: req.user.collection || 'users',
              value: req.user.id,
            };
          }

          const productId = typeof data.product === 'object' ? data.product.id : data.product;
          const moveQty = Number(data.quantity) || 0;
          const delta = data.type === 'in' ? Math.abs(moveQty) : -Math.abs(moveQty);

          // ─────────────────────────────────────────────────────────────────────
          // ATOMIC UPDATE CON LECTURA PREVIA (Solución para Race Condition)
          // ─────────────────────────────────────────────────────────────────────
          // Usamos { new: false } para obtener el documento TAL COMO ESTABA
          // *antes* del $inc. Esto nos da el 'previousStock' exacto en el
          // milisegundo preciso en que se realiza la operación atómica.
          //
          // ¡IMPORTANTE! No calcular previousStock como (finalQuantity - delta)
          // porque si otra operación concurrente modificó el producto entre
          // el $inc y el cálculo, el resultado sería incorrecto (el "salto" del Kardex).
          // ─────────────────────────────────────────────────────────────────────
          const productModel = (req.payload as any).collections['productos'].Model;
          const warehouseField = data.warehouse || 'MAIN';
          
          // --- NUEVO: Validaciones previas (Decimals y Positive) ---
          if (moveQty <= 0) {
            throw reglaNegocio('La cantidad del movimiento debe ser mayor a cero.');
          }

          const productData = await req.payload.findByID({
            collection: 'productos',
            id: productId,
            depth: 0,
          });

          if (!productData) {
            throw reglaNegocio(`Producto ${productId} no encontrado.`);
          }

          if (!productData.allowDecimals && !Number.isInteger(moveQty)) {
            throw reglaNegocio(`El producto "${productData.title}" no permite cantidades con decimales.`);
          }

          // Validar notas obligatorias para ajustes ANTES de mutar producto/lotes:
          // si esta validación corre después (como antes), un rechazo deja el stock
          // ya modificado sin movimiento persistido (estado parcial sin rastro).
          if (['shrinkage', 'manual_adjustment', 'internal_consumption', 'increase_adjustment', 'decrease_adjustment', 'initial_balance'].includes(data.concept) && !data.notes) {
            throw reglaNegocio('Debe proporcionar una justificación (notas) para los ajustes manuales y mermas.');
          }
          // --------------------------------------------------------

          // Mapear el almacén del Kardex al campo real en la DB del producto
          const fieldMap: Record<string, string> = {
            'MAIN': 'stockMain',
            'RECEPTION': 'stockReception',
            'SHOWROOM': 'stockShowroom',
            'DAMAGED': 'stockDamaged'
          };

          const targetField = fieldMap[warehouseField] || 'stockMain';
          
          // Actualización Atómica: Incrementamos el almacén específico Y el total global
          const updateObj: any = { 
            $inc: { 
              [targetField]: delta, 
              quantity: delta, 
              kardexSequence: 1 
            } 
          };

          // --- NUEVO: Guard atómico contra stock negativo ---
          const query: any = { _id: productId };
          if (data.type === 'out') {
             // Asegurar que el bucket tenga al menos la cantidad que vamos a restar
             query[targetField] = { $gte: Math.abs(moveQty) };
          }

          const productBefore = await productModel.findOneAndUpdate(
            query,
            updateObj,
            { new: false, useFindAndModify: false }
          );

          if (!productBefore) {
            // Si falla, verificamos si fue por falta de stock o por inexistencia
            const exists = await productModel.exists({ _id: productId });
            if (exists) {
               throw reglaNegocio(`Stock insuficiente en el almacén '${warehouseField}' para procesar la salida de ${Math.abs(moveQty)} unidades del producto '${productData?.title || productId}'.`);
            }
            throw reglaNegocio(`Producto ${productId} no encontrado o inaccesible para actualizar stock.`);
          }

          // === RECONCILIAR COMBOS REACTIVOS (Fase 68) ===
          // Disparamos el recálculo en segundo plano para no demorar la respuesta de la API
          recalculateCombosContainingProduct(productId.toString(), req).catch(
            /* istanbul ignore next -- inalcanzable: recalculateCombos ya captura sus errores internamente y nunca rechaza */
            err => {
              console.error('[Kardex] Error disparando el recalculo de combos:', err);
            });

          // ─────────────────────────────────────────────────────────────────────
          // NUEVO: GESTIÓN DE LOTES (Fase 58 - FEFO)
          // ─────────────────────────────────────────────────────────────────────
          const lotsModel = (req.payload as any).collections['inventory-lots'].Model;
          const lotNumber = data.lotNumber;
          const expiryDate = data.expiryDate;

          // A. PROCESAR ENTRADA (type: 'in')
          if (data.type === 'in' && lotNumber) {
            console.log(`[Kardex] Registrando entrada en LOTE: ${lotNumber} para el producto ${productId}`);
            const lotDoc = await lotsModel.findOneAndUpdate(
              {
                product: productId,
                lotNumber: lotNumber,
                warehouse: warehouseField
              },
              {
                $inc: { quantity: Math.abs(moveQty) },
                $set: { expiryDate: expiryDate ? new Date(expiryDate) : undefined, updatedAt: new Date() },
                $setOnInsert: { createdAt: new Date() }
              },
              { new: true, upsert: true, useFindAndModify: false }
            );
            data.lot = lotDoc._id.toString();
          }

          // A.1 ENTRADA SIN LOTE (ajustes de cargo, balance inicial, import): antes
          // subían el bucket del producto pero NO creaban lote, así que al vender por
          // FEFO el fallback empujaba el lote INICIAL a negativo → bucket≠suma de lotes.
          // Canalizamos toda entrada sin lote al lote INICIAL para mantener el invariante.
          // (cancellation/reversion se manejan aparte en A.2 y traen su propio lote.)
          else if (data.type === 'in' && !['cancellation', 'reversion'].includes(data.concept)) {
            const lotDoc = await lotsModel.findOneAndUpdate(
              { product: productId, lotNumber: 'INICIAL', warehouse: warehouseField },
              { $inc: { quantity: Math.abs(moveQty) }, $set: { updatedAt: new Date() }, $setOnInsert: { createdAt: new Date(), isInitial: true } },
              { new: true, upsert: true, useFindAndModify: false }
            );
            data.lot = lotDoc._id.toString();
          }

          // A.2 PROCESAR ANULACIÓN / REVERSIÓN (type: 'in' y concept: 'cancellation')
          if (data.type === 'in' && ['cancellation', 'reversion'].includes(data.concept)) {
            console.log(`[Kardex] Procesando REVERSIÓN de stock para producto ${productId}. Buscando origen...`);
            
            // Intentar encontrar el movimiento de salida original
            // Buscamos un documento de referencia similar (ej: "Orden: ORD-001" vs "Anulación Orden: ORD-001")
            const refText = data.referenceDocument || "";
            const searchRef = refText.split(': ').pop() || ''; // Extraer el identificador (ej: "ORD-001")

            // Escapar metacaracteres y anclar al final: sin el ancla, "ORD-1" matchea
            // "ORD-10"/"ORD-100" y la reversión repone lotes de la orden equivocada.
            const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

            const originalMove = await (req.payload as any).collections['inventory-movements'].Model.findOne({
              product: productId,
              type: 'out',
              referenceDocument: { $regex: `${escapeRegExp(searchRef)}$`, $options: 'i' }
            }).sort({ createdAt: -1 });

            if (originalMove && originalMove.lotDetails && originalMove.lotDetails.length > 0) {
              console.log(`[Kardex] Origen encontrado. Revirtiendo ${originalMove.lotDetails.length} lotes.`);
              const reversedAllocations = [];
              for (const alloc of originalMove.lotDetails) {
                // Devolver a cada lote su cantidad proporcional de la anulación
                // (Si es anulación parcial, calculamos el ratio, si es total es 1:1)
                const ratio = Math.abs(moveQty) / Math.abs(originalMove.quantity || 1);
                const qtyToIn = Math.round(alloc.quantity * ratio * 10000) / 10000;

                await lotsModel.updateOne(
                  { _id: typeof alloc.lot === 'object' ? alloc.lot.id : alloc.lot },
                  { $inc: { quantity: qtyToIn } }
                );
                reversedAllocations.push({
                   lot: typeof alloc.lot === 'object' ? alloc.lot.id : alloc.lot,
                   lotNumber: alloc.lotNumber,
                   quantity: qtyToIn
                });
              }
              data.lotDetails = reversedAllocations;
              if (reversedAllocations.length > 0) data.lot = reversedAllocations[0].lot;
            } else {
              // Fallback: Si no hay origen claro, devolver al lote "INICIAL"
              console.log(`[Kardex] No se encontró origen exacto. Devolviendo stock al lote INICIAL.`);
              const lotDoc = await lotsModel.findOneAndUpdate(
                { product: productId, lotNumber: 'INICIAL', warehouse: warehouseField },
                { $inc: { quantity: Math.abs(moveQty) } },
                { new: true, upsert: true }
              );
              data.lot = lotDoc._id.toString();
            }
          }

          // B. PROCESAR SALIDA (type: 'out')
          if (data.type === 'out') {
            const qtyToSubtract = Math.abs(moveQty);
            let remaining = qtyToSubtract;
            const allocations = [];

            // Resultado de updateOne: si el driver no reporta modifiedCount asumimos éxito
            // (comportamiento previo) — solo tratamos como carrera perdida el 0 explícito.
            const wasModified = (res: any) => ((res?.modifiedCount ?? res?.nModified ?? 1) > 0);

            // Conceptos de salida que consumen lotes. shrinkage/internal_consumption/
            // manual_adjustment descontaban el producto sin tocar lotes (divergencia).
            // 'cancellation' incluido: los descargos de anulación (compra/traspaso/recepción)
            // pasan un lote específico, pero si ese lote ya no cubre (vaciado por ventas FEFO
            // o carrera perdida) deben caer a la cascada en vez de mover solo el bucket.
            const FEFO_OUT_CONCEPTS = ['order', 'transfer', 'decrease_adjustment', 'transformation_out', 'shrinkage', 'internal_consumption', 'manual_adjustment', 'cancellation'];

            // Si viene un lote específico (ej. devolución o ajuste manual a lote concreto):
            // decremento condicional — sin guard, dos procesos concurrentes dejan el lote negativo.
            let specificLotHandled = false;
            if (data.lot) {
              const specificLotId = typeof data.lot === 'object' ? data.lot.id : data.lot;
              const specificRes = await lotsModel.updateOne(
                { _id: specificLotId, quantity: { $gte: qtyToSubtract } },
                { $inc: { quantity: -qtyToSubtract } }
              );
              specificLotHandled = wasModified(specificRes);
              if (!specificLotHandled) {
                console.warn(`[Kardex] Lote específico ${specificLotId} sin saldo suficiente (carrera o desincronización). Cayendo a cascada FEFO.`);
                data.lot = undefined;
              }
            }

            // Venta Normal / FEFO (o lote específico que perdió la carrera)
            if (!specificLotHandled && FEFO_OUT_CONCEPTS.includes(data.concept)) {
              console.log(`[Kardex] Iniciando Cascada FEFO para ${qtyToSubtract} unidades de ${productId} en ${warehouseField}`);

              // Buscar lotes disponibles ordenados por vencimiento (FEFO)
              const availableLots = await lotsModel.find({
                product: productId,
                warehouse: warehouseField,
                quantity: { $gt: 0 }
              }).sort({ expiryDate: 1, createdAt: 1 });

              for (const lot of availableLots) {
                if (remaining <= 0) break;

                const take = Math.min(lot.quantity, remaining);
                // Guard $gte: si otro proceso consumió este lote entre el find y aquí,
                // se salta sin asignarlo y el restante cae al fallback INICIAL.
                const takeRes = await lotsModel.updateOne(
                  { _id: lot._id, quantity: { $gte: take } },
                  { $inc: { quantity: -take } }
                );
                if (!wasModified(takeRes)) continue;

                allocations.push({
                  lot: lot._id.toString(),
                  lotNumber: lot.lotNumber,
                  quantity: take
                });
                remaining -= take;
              }

              // Si aún queda cantidad (Stock en lotes insuficiente vs total)
              // Usamos el lote "INICIAL" o uno genérico como fallback para no bloquear.
              // Este decremento va SIN guard a propósito: es la válvula que absorbe la
              // desincronización lotes↔bucket para que la venta nunca se bloquee cuando
              // el bucket del producto sí tiene stock (el negativo queda visible en INICIAL).
              if (remaining > 0) {
                // ALERTA de deriva: el bucket tenía stock pero los lotes no lo cubrían.
                // El prefijo [INVENTORY_DRIFT] permite alertar/grep en logs y el job de
                // reconciliación nocturna lo detecta como LOT_MISMATCH. No bloquea la venta.
                console.warn(`[INVENTORY_DRIFT] FEFO fallback: lotes insuficientes para producto ${productId} en ${warehouseField}. Faltante ${remaining} absorbido por lote INICIAL (posible negativo). Revisar reconciliación.`);
                // Intentar buscar CUALQUIER lote existente para este producto en este almacén antes de crear uno nuevo
                let fallbackLot = await lotsModel.findOne({ product: productId, warehouse: warehouseField }).sort({ createdAt: 1 });
                
                if (!fallbackLot) {
                  // Si no existe ninguno, crear el INICIAL
                  fallbackLot = await lotsModel.create({
                    product: productId,
                    lotNumber: 'INICIAL',
                    warehouse: warehouseField,
                    quantity: -remaining,
                    isInitial: true
                  });
                } else {
                  // Si existe alguno, descontar la deuda de ese (preferiblemente el INICIAL si existe por nombre)
                  const initialCandidate = await lotsModel.findOne({ product: productId, warehouse: warehouseField, lotNumber: 'INICIAL' });
                  const targetLot = initialCandidate || fallbackLot;
                  await lotsModel.updateOne({ _id: targetLot._id }, { $inc: { quantity: -remaining } });
                  fallbackLot = targetLot;
                }
                allocations.push({
                  lot: fallbackLot._id.toString(),
                  lotNumber: 'INICIAL',
                  quantity: remaining
                });
              }

              data.lotDetails = allocations;
              if (allocations.length > 0) data.lot = allocations[0].lot; // Asignar el primero como referencia principal
            }
          }

          const round4 = (num: number) => Math.round(num * 10000) / 10000;

          // previousStock = valor exacto ANTES del $inc (atómico, sin cálculo derivado)
          const exactPreviousStock = round4(Number(productBefore.quantity) || 0);
          const exactNewStock = round4(exactPreviousStock + delta);
          const roundedDelta = round4(delta);

          // Corregir redondeo en el producto maestro si es necesario
          if (exactNewStock !== round4(Number(productBefore.quantity) + delta)) {
            await productModel.updateOne({ _id: productId }, { $set: { quantity: exactNewStock } });
          }

          const exactWarehousePreviousStock = round4(Number(productBefore[targetField]) || 0);
          const exactWarehouseNewStock = round4(exactWarehousePreviousStock + delta);

          data.sequenceNumber = (Number(productBefore.kardexSequence) || 0) + 1;
          data.previousStock = exactPreviousStock;
          data.newStock = exactNewStock;
          data.warehousePreviousStock = exactWarehousePreviousStock;
          data.warehouseNewStock = exactWarehouseNewStock;
          data.quantity = roundedDelta; // Guardar con signo correcto y redondeado
        }
        return data;
      }
    ],
    afterChange: [
      // Ya no necesitamos afterChange aquí para actualizar el stock, 
      // pues se hizo de forma atómica en beforeChange.
    ]
  },
  fields: [
    {
      name: 'product',
      type: 'relationship',
      relationTo: 'productos',
      required: true,
      label: 'Producto',
    },
    {
      name: 'sequenceNumber',
      type: 'number',
      label: 'Nro. de Secuencia',
      admin: {
        readOnly: true,
        description: 'Orden cronológico exacto de la transacción',
      }
    },
    {
      name: 'type',
      type: 'select',
      required: true,
      label: 'Tipo de Movimiento',
      options: [
        { label: 'Entrada (+)', value: 'in' },
        { label: 'Salida (-)', value: 'out' },
      ],
      admin: {
        position: 'sidebar',
      }
    },
    {
      name: 'concept',
      type: 'select',
      required: true,
      label: 'Concepto / Motivo',
      options: [
        { label: 'Orden de Venta', value: 'order' },
        { label: 'Cancelación / Reversión', value: 'cancellation' },
        { label: 'Compra a Proveedor', value: 'purchase' },
        { label: 'Recepción de Mercancia', value: 'reception' },
        { label: 'Transferencia entre Almacenes', value: 'transfer' },
        { label: 'Merma / Daño', value: 'shrinkage' },
        { label: 'Consumo Interno', value: 'internal_consumption' },
        { label: 'Ajuste Manual', value: 'manual_adjustment' },
        { label: 'Cargo al Inventario (+)', value: 'increase_adjustment' },
        { label: 'Descargo de Inventario (-)', value: 'decrease_adjustment' },
        { label: 'Balance Inicial', value: 'initial_balance' },
        { label: 'Entrada por Transformación a Detal', value: 'transformation_in' },
        { label: 'Salida por Transformación a Detal', value: 'transformation_out' },
      ],
    },
    {
      name: 'warehouse',
      label: 'Almacén',
      type: 'select',
      required: true,
      defaultValue: 'MAIN',
      options: [
        { label: 'Sala de Ventas (Disponible)', value: 'MAIN' },
        { label: 'Recepción (Staging)', value: 'RECEPTION' },
        { label: 'Showroom (Exhibición)', value: 'SHOWROOM' },
        { label: 'Mermas / Dañados', value: 'DAMAGED' },
      ],
      admin: {
        description: 'Ubicación física donde se registra este movimiento.',
      }
    },
    {
      name: 'warehousePreviousStock',
      type: 'number',
      admin: { readOnly: true, hidden: true }
    },
    {
      name: 'warehouseNewStock',
      type: 'number',
      admin: { readOnly: true, hidden: true }
    },
    {
      name: 'quantity',
      type: 'number',
      required: true,
      label: 'Cantidad Movida',
      admin: {
        description: 'Se calculará como positivo/negativo automáticamente según el Tipo.',
      }
    },
    {
      name: 'previousStock',
      type: 'number',
      admin: {
        readOnly: true,
      },
      label: 'Stock Anterior'
    },
    {
      name: 'newStock',
      type: 'number',
      admin: {
        readOnly: true,
      },
      label: 'Nuevo Stock'
    },
    {
      name: 'referenceDocument',
      type: 'text',
      label: 'Referencia (Nro Orden, Factura, etc.)',
      admin: {
        position: 'sidebar',
      }
    },
    {
      name: 'user',
      type: 'relationship',
      relationTo: ['users', 'admins', 'vendedores', 'supervisores'],
      admin: {
        readOnly: true,
        position: 'sidebar',
      },
      label: 'Responsable',
    },
    {
      name: 'notes',
      type: 'textarea',
      label: 'Notas / Justificación',
      required: false,
    },
    {
      name: 'lot',
      type: 'relationship',
      relationTo: 'inventory-lots',
      label: 'Lote Principal',
      admin: {
        position: 'sidebar',
        description: 'Lote afectado por este movimiento.',
      }
    },
    {
      name: 'lotNumber',
      type: 'text',
      admin: { hidden: true } // Campo auxiliar para inyectar via API
    },
    {
      name: 'expiryDate',
      type: 'date',
      admin: { hidden: true } // Campo auxiliar para inyectar via API
    },
    {
      name: 'lotDetails',
      label: 'Desglose por Lotes (FEFO)',
      type: 'array',
      admin: {
        readOnly: true,
        condition: (data) => data?.lotDetails?.length > 1
      },
      fields: [
        {
          type: 'row',
          fields: [
            { name: 'lot', type: 'relationship', relationTo: 'inventory-lots', admin: { width: '50%' } },
            { name: 'lotNumber', type: 'text', admin: { width: '30%' } },
            { name: 'quantity', type: 'number', admin: { width: '20%' } },
          ]
        }
      ]
    }
  ],
};

export default InventoryMovements;
