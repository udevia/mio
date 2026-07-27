# Informe: integridad de inventario

Auditoría y corrección de los flujos que mueven inventario (recepción, compra,
transformación, venta/POS, ajustes, traspasos) y del sugerido de compras.

**Contexto técnico.** Todo el stock lo mueve un solo motor: el hook `beforeChange`
de `inventory-movements` (`src/collections/InventoryMovements.ts`). Ahí se hace el
`$inc` atómico del producto (con guard `$gte` anti-negativo) y, por separado, la
mutación de lotes (`inventory-lots`). El stock vive **duplicado**: buckets en el
producto (`stockMain/stockReception/stockShowroom/stockDamaged` + `quantity`) y
suma de lotes. No hay transacciones Mongo (standalone), así que cada secuencia
multi-escritura puede quedar a medias. El "FIFO" real es **FEFO** (por `expiryDate`).

Invariantes que el sistema asume y que esta corrección protege:
- `quantity == stockMain + stockReception + stockShowroom + stockDamaged`
- `bucket del almacén == suma de lotes de ese almacén` (cuando todo entró con lote)

---

## Parte 1 — Corregido en este PR

### 1. Motor Kardex (`InventoryMovements.ts`)
- **Validación de notas movida antes del `$inc`.** Antes se validaba al final: un
  rechazo dejaba el producto ya mutado sin movimiento persistido (estado parcial
  sin rastro).
- **Regex de reversión escapado y anclado** (`…$`). Antes `ORD-1` matcheaba
  `ORD-10`/`ORD-100`: la reposición de una anulación podía restaurar lotes de la
  orden equivocada.
- **Guard atómico en el descuento de lotes** (cascada FEFO y salida a lote
  específico): `updateOne({ _id, quantity: { $gte: take } }, …)` + chequeo de
  `modifiedCount`. Dos ventas concurrentes del mismo producto ya no dejan lotes
  negativos; el que pierde la carrera cae al fallback INICIAL existente (la venta
  nunca se bloquea más que antes).
- **Conceptos de salida que no tocaban lotes** (`shrinkage`, `internal_consumption`,
  `manual_adjustment`) ahora consumen lotes vía FEFO. Antes descontaban el bucket
  del producto pero jamás los lotes → divergencia sistémica bucket↔lotes.

### 2. Idempotencia y ciclo de vida de documentos
Nuevo helper `src/collections/inventory-doc-integrity.ts` aplicado a **Recepciones,
Ajustes, Traspasos y Compras**:
- Flag persistido `inventoryProcessedAt` reclamado con `findOneAndUpdate` atómico:
  el toggle `completed→draft→completed` y dos requests concurrentes ya no duplican
  el cargo. `completed→draft` queda bloqueado (protege también documentos legacy
  sin flag, por `status === 'completed'`).
- Ítems/almacén congelados una vez aplicado el inventario; documento `cancelled`
  congelado; solo se anula lo que está `completed`.
- **Transformación** (`routes/inventory-transformation.ts`): lock atómico
  `pending→processing` sobre la orden. Un retry del cliente (timeout con éxito
  real), doble click o dos pestañas ya no re-ejecutan la transformación → **409**.
  El estado `processing` está protegido contra manipulación manual (H-03).
- **Órdenes de venta** (`Orders.ts`): flag `inventoryReverted` reclamado
  atómicamente. Antes, **anular y luego eliminar** una orden reponía el stock DOS
  veces (la CxC tenía guard de idempotencia, el inventario no). Cinturón adicional
  en `beforeDelete`: detecta una reposición previa en el Kardex (acotada por la
  fecha de creación de la orden, porque los números de orden se reutilizan).

### 3. Anulación con contra-asientos (storno) y delete bloqueado
En Recepciones, Compras, Ajustes y Traspasos:
- `beforeDelete` **prohíbe eliminar** un documento con inventario aplicado y no
  revertido (borrarlo dejaba stock fantasma sin documento origen). Se anula con el
  estado `cancelled`, que genera los movimientos inversos **una sola vez**
  (`inventoryRevertedAt`):
  - Recepción: descarga RECEPTION del lote exacto y restaura
    `receivedQuantity`/`pendingQuantity`/status de las OC.
  - Compra: repone RECEPTION (con lotes exactos, si venía de recepción) y descarga
    el almacén destino. La CxP asociada se **reporta para gestión manual** (puede
    tener pagos aplicados).
  - Ajuste: contra-asiento del tipo inverso.
  - Traspaso: repone origen y descarga destino lote a lote.

### 4. Rollback compensatorio (patrón saga, ya usado en `Purchases.ts`)
Cuando una secuencia multi-escritura falla a mitad, se revierten los movimientos
ya aplicados (best-effort, sin transacción real), se libera el lock y el documento
vuelve a `draft`/`pending`:
- **Transformación**: `payload.create` ahora recibe `req`; ante fallo del IN tras
  el OUT, se compensa (antes el bulto salía y las unidades nunca entraban = stock
  perdido, sin reversa).
- **Traspasos**: si el IN al destino falla tras el OUT del origen, se repone el
  origen. Además la entrada al destino ahora replica los lotes que salieron (antes
  el destino acumulaba stock sin lotes y el origen los perdía).
- **Recepciones**: el `catch` que se tragaba el error del descuento de la OC (stock
  cargado con OC intacta = doble entrada posible) ahora compensa y propaga.

### 5. Lotes: `split-lot` atómico
`routes/lot-management.ts`: el origen se descuenta con `findOneAndUpdate`
condicional (`$gte` + `$inc`) en vez de leer el saldo y escribir el valor absoluto.
Dos fraccionamientos concurrentes ya no se pisan (lost update).

### 6. Hardening de herramientas de reparación
`lot-management.ts` e `inventory-fix.ts`: middleware de defensa en profundidad
(403 sin usuario) por si el router se montara sin el `requirePermission` del
server. `GET /rebuild-kardex` ahora deja `logAudit` (era el único endpoint mutador
sin rastro).

### 7. Sugerido de compras (`routes/purchase-suggestion.ts`)
- Resta las cantidades **en tránsito** (pendiente de recibir en OCs
  `draft/sent/partial`). Antes, generar una OC desde la vista y recargar volvía a
  sugerir la misma compra → doble pedido. Nueva columna "En Tránsito" en la vista.
- La ventana de demanda filtra por `createdAt` (fecha real de venta) en vez de
  `updatedAt` (una orden vieja editada hoy inflaba la demanda del periodo).

### 8. Segundo barrido (regresiones y gaps encontrados tras los fixes)
Una segunda auditoría sobre la rama ya corregida encontró y arregló:
- **Documento atascado en `cancelled`.** Los catch de reversión (Receptions,
  Purchases, Ajustes, Traspasos) no restauraban el `status` que Payload ya había
  commiteado, así que un fallo a mitad dejaba el documento en `cancelled` con el
  inventario a medio revertir y congelado por el ciclo de vida. Fix: `restoreStatusRaw`
  en el catch + guard en `beforeChange` que valida disponibilidad ANTES de commitear
  (anular una recepción ya facturada a Sala, o una compra cuyo stock ya se vendió,
  ahora se rechaza con error limpio sin tocar inventario).
- **Traspaso**: `relId(m.lot)` devolvía el Buffer del ObjectId (viene de un `find`
  crudo) → la descarga del destino al anular estaba rota. Ahora `String(m.lot)`.
- **Motor**: `cancellation` añadido a `FEFO_OUT_CONCEPTS`. El descargo de anulación
  con lote específico agotado (vendido por FEFO o carrera perdida) movía el bucket
  sin tocar lotes → divergencia. Ahora cae a la cascada FEFO.
- **CxP de compra anulada**: se cancela si no tiene pagos aplicados; con pagos se
  deja abierta y se avisa para nota de crédito/devolución (antes quedaba como pasivo
  abierto sin rastro).
- **Sugerido**: `inTransit` distribuye combos y unidad→bulto igual que la demanda
  (antes el tránsito de líneas de unidad/combo quedaba huérfano y se re-sugería); la
  ventana moderna acota por `ERP_START_DATE` para no doble-contar con el histórico.
- **Transformación**: `POST /order/:id/reset` recupera órdenes atascadas en
  `processing` tras un crash (solo si no hay movimientos aplicados).

### 9. Entrada sin lote → lote INICIAL (hallazgo de la simulación de un día)
Una simulación e2e de un día completo de almacén (arrancando del sugerido) destapó
que el stock que entra por **ajuste de cargo, balance inicial o import** subía el
bucket del producto pero **no creaba lote** (el motor solo creaba lote si el `'in'`
traía `lotNumber`). Al vender por FEFO, el fallback empujaba el lote INICIAL a
negativo → el bucket quedaba correcto pero `suma de lotes` divergía (40 uds en la
sim). El Kardex reconciliaba (por eso `quantity==buckets` no lo detectaba); rompía
`bucket==lotes`. Fix: todo `'in'` sin lote se canaliza al lote INICIAL del almacén,
simétrico al fallback de salida. Con esto `bucket == suma de lotes` se sostiene
siempre, incluso para stock de ajustes/import.

### 10. Red de seguridad (controles para subir la estabilidad de ~88 a ~93)
- **Reconciliación**: `/scan` detecta ahora también `LOT_MISMATCH` (bucket vs suma de
  lotes). Servicio `reconcileAll` reutilizable + **cron nocturno** env-gated
  (`RECON_ENABLED`) que alerta `[INVENTORY_DRIFT]` y audita descuadres, y una
  **pantalla admin** (`/reconciliation`) que muestra maestro vs kardex vs lotes por
  producto y corrige desde el Kardex. Es la red que caza cualquier deriva futura.
- **Guard anti-inflado en órdenes**: bloquea agregar ítems a una orden ya creada y
  reactivar una orden anulada (los vectores de inflado vía Local API).
- **Observabilidad**: marca `[INVENTORY_DRIFT]` cuando el fallback FEFO puede dejar el
  lote INICIAL negativo.
- **Test de concurrencia** (`e2e/08-concurrencia`): descargos simultáneos con demanda
  > stock; el guard `$gte` deja pasar solo lo que cabe, nunca sobreventa, ledger
  reconcilia. Evidencia del guard bajo paralelismo real.

### 11. Numeración atómica de documentos (contador de secuencia)
Nuevo servicio `services/sequence.ts` + colección `counters`. `nextSequence(key,{prefix,pad})`
usa un `$inc` atómico sobre un doc por secuencia → cada creación concurrente recibe un
número único, eliminando la colisión del "buscar última + 1". Aplicado a Orders
(`ORD-`) y PurchaseOrders (`OC-`); el `bulk-po` del sugerido delega en el hook de la
colección (clave compartida, cierra la doble fuente de `OC-`). `seedSequence` siembra
cada contador al máximo existente en el arranque (idempotente, `$max`). Modelo
replicable a cualquier documento numerado (recepciones/facturas) agregando su clave.

### Verificación
- **979 tests unitarios** (jest) verdes, gate de cobertura 100% stmts/lines/funcs.
  Cada bug tiene un test de regresión que falla contra el código anterior.
- **Suite e2e** (Playwright + aserciones Mongo) — herramienta **interna/local, no
  versionada** (fuera del repo y del CI; sirve para entender los flujos y verificar
  contra un dump real). Se corrió verde 2× durante esta auditoría. Cada flujo se
  ejercita por el endpoint/pantalla del operador y verifica los invariantes
  stock↔lotes↔kardex antes/después. Incluye:
  - `06-dia-completo`: simula un día (sugerido→OC→recepción→facturación→
    transformación→ventas→merma→traspaso) y al cierre **reconstruye el stock desde el
    Kardex** exigiendo `bucket == suma de movimientos == suma de lotes` en los 4
    almacenes de los 3 productos.
  - `07-caos`: acciones adversariales (re-completar, borrar aplicado, sobreventa,
    cantidades negativas, traspaso imposible, doble anulación+eliminar, retry
    concurrente de transformación, escritura directa al kardex). Cada intento se
    rechaza o es no-op; el ledger cierra reconciliado.
  
- **A2 verificado inactivo en producción** (SSH read-only, jul 2026): sin variables
  A2 en el `.env` de prod (autosync default `false`), 0 movimientos A2/import en el
  Kardex jamás, y 0 líneas `[Sync A2]`/`[A2 Push]` en los logs de pm2 (66h uptime).
  El riesgo A2 de la Parte 2 es **latente, no activo**.

---

## Parte 2 — Documentado, NO tocado (decisión de negocio o fase 2)

Estos puntos son fuentes reales de distorsión pero su corrección cambia contratos
externos o excede el alcance del PR. Se listan para decidirlos aparte.

### A2 Softway (integración externa) — el más relevante
- **A2 push escribe `quantity` directo saltándose el Kardex.**
  `routes/a2-push-products.ts` mapea `existencia→quantity` (`:48-50`) y hace
  `payload.update` (`:171`): sin movimiento, sin lotes, sin buckets → **rompe el
  invariante `quantity == suma de buckets`**. Fix candidato de 1 línea (quitar
  `quantity`/`existencia`/`stock` del mapeo), pero cambia el contrato con A2:
  decidir si A2 puede o no fijar existencias directamente.
- **A2 pull / import masivo: ajuste delta check-then-act.**
  `routes/sync-a2-products.ts:113-149` e `routes/import-products.ts:455-532` leen
  `quantity`, calculan un delta y crean un `manual_adjustment`. Una venta
  concurrente entre la lectura y el ajuste produce un delta erróneo. Además el
  delta se aplica al bucket MAIN (sesgo de almacén) y sin `lotNumber` (stock sin
  lote → futuros fallback INICIAL).
- **Dirección del sync (verificada): unidireccional A2→ecommerce.** No existe push
  de ventas ecommerce→A2 en este backend. Si A2 no registra las ventas del
  ecommerce por otra vía, cada ciclo de sync **restaura stock ya vendido**.
  Confirmar el flujo real con el negocio.

### Diseño de ventas
- **La orden descarga inventario al CREARSE, sin importar el estado.**
  `Orders.ts` afterChange(create) descuenta siempre; un borrador/cotización ya
  mueve stock, y **editar una orden agregando ítems no descarga los nuevos** (el
  descargo y la barrera de stock viven solo en la rama `create`). Al anular, la
  reversión itera sobre los `products` actuales y repone TODOS, inflando inventario
  con los ítems que nunca salieron; y reactivar una orden anulada no re-descarga
  (queda repuesta con la orden activa = doble disponibilidad). Mitigante: los
  subcampos `product`/`quantity`/`price` son `access.update:()=>false`, así que la
  UI/REST no puede crecer el array (solo Local API/`overrideAccess`). El arreglo
  ERP-correcto es *reserva* de stock (reservar al ordenar, descargar al despachar),
  no un parche. Ligado al proyecto de venta en calle/preventa.

### Transformación ad-hoc sin dedup
- El lock `pending→processing` solo aplica cuando `/execute` recibe `orderId`. Una
  transformación armada a mano (sin borrador guardado) usa `batchId = TR-{timestamp}`
  y no toma lock: doble clic / retry por timeout / dos pestañas la ejecutan dos veces.
  El guard client-side existe. Fix futuro: exigir siempre una orden (guardar borrador
  antes de ejecutar) o un token de idempotencia por request.

### Sugerido: cold-start de productos sin historial
- Un producto **nunca vendido** tiene velocidad 0 → `targetStock` 0 → sugerido 0: no
  aparece en el sugerido salvo con `showAll`. Es un límite **inherente** del modelo por
  velocidad: sin señal de demanda no se puede *calcular* una cantidad (meterle un número
  fijo sería inventar).
- Products tiene campos de reorden (`minReorderPoint`, `maxReorderPoint`,
  `optimalReorderPoint`) que **el sugerido ignora** y que están **0% poblados** en prod
  (0 de 4773). Podrían usarse como piso del target (`max(velocidad, optimalReorderPoint)`)
  para cubrir el cold-start, pero no aportan hasta que el comprador los configure.
- **Decisión (jul 2026): quedarnos solo con velocidad por ahora.** La velocidad es la
  señal correcta y dinámica para los productos que venden; el reorden estático se
  desactualiza y nadie lo mantiene. Para el cold-start, la opción no-invasiva pendiente
  es solo *visibilidad* (un bucket "sin histórico / revisar" con stock ≤ 0, activos y con
  proveedor, cantidad manual), no cálculo. No implementado por ahora.

### Otros
- **Colisión de numeración de órdenes/OC bajo concurrencia — CORREGIDO.** El `number`
  (`ORD-XXXXX`) y el `poNumber` (`OC-XXXX`) se generaban "buscar última + 1": checkouts
  simultáneos calculaban el mismo número y todas menos una fallaban con 500 (índice
  único). Además el `OC-XXXX` se generaba en dos fuentes (colección + `bulk-po`) que
  colisionaban entre sí incluso sin concurrencia. Fix (sección 11): contador atómico
  (`counters` + `nextSequence` con `$inc`), sembrado al máximo existente en el arranque.
  Verificado por e2e (12 ventas simultáneas → 12 números únicos).
- **Corrección de redondeo `InventoryMovements.ts`**: un `updateOne $set quantity`
  fuera del `$inc` puede pisar un `$inc` concurrente. Efecto marginal.
- **Deriva de ledger de lotes bajo concurrencia (LOW).** El guard FEFO usa
  `$gte: take` con el `take` calculado sobre el snapshot del `find`; si el lote bajó
  entre medias, se salta entero y todo el restante cae al lote INICIAL (que puede
  quedar negativo). El bucket del producto sigue correcto (ese guard es la barrera
  real anti-sobreventa); es una imprecisión de qué lote absorbe el faltante, no una
  sobreventa. Es la "válvula" documentada.
- **Compensación best-effort (techo sin transacciones).** Si un item falla a mitad
  y la propia compensación también falla, puede quedar stock aplicado con el lock
  liberado; re-completar re-aplicaría. Es el límite inherente de Mongo standalone;
  los locks atómicos lo acotan pero no lo eliminan. Un job de reconciliación (abajo)
  es la red final.
- **Fase 2 recomendada**: job de reconciliación periódica producto↔lotes↔kardex
  (patrón ERP estándar). Hoy `inventory-fix.ts /scan` es la semilla: detecta
  mismatches pero no corre solo. Cerraría los LOW de arriba de raíz.
