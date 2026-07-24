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

### Verificación
- **942 tests unitarios** (jest) verdes, gate de cobertura 100% stmts/lines/funcs.
  Cada bug tiene un test de regresión que falla contra el código anterior.
- **Suite e2e** (`e2e/`, Playwright + aserciones Mongo, 11 specs) verde contra un
  dump real: cada flujo se ejercita por el endpoint/pantalla del operador y se
  verifican los invariantes stock↔lotes↔kardex antes/después. Ver `e2e/README.md`.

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
  mueve stock, y **editar una orden agregando ítems no descarga los nuevos**. El
  arreglo ERP-correcto es *reserva* de stock (reservar al ordenar, descargar al
  despachar), no un parche. Ligado al proyecto de venta en calle/preventa.

### Otros
- **Correlativo `OC-XXXX` de `bulk-po`** (`purchase-suggestion.ts:457-471`): deriva
  el número del último PO por regex; puede colisionar con POs existentes
  (`poNumber invalid`). Preexistente; conviene un contador atómico.
- **Corrección de redondeo `InventoryMovements.ts`**: un `updateOne $set quantity`
  fuera del `$inc` puede pisar un `$inc` concurrente. Efecto marginal.
- **Fase 2 recomendada**: job de reconciliación periódica producto↔lotes↔kardex
  (patrón ERP estándar). Hoy `inventory-fix.ts /scan` es la semilla: detecta
  mismatches pero no corre solo.
