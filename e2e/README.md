# Suite e2e de integridad de inventario

Prueba los flujos reales de inventario (recepción, compra, transformación, venta,
ajustes, traspasos, sugerido) contra **la BD Mongo de verdad**, tomando un
snapshot del stock/lotes/kardex antes y después de cada operación y verificando
los invariantes (`quantity == suma de buckets`, `bucket == suma de lotes`).

Cada spec ejercita el **mismo endpoint/pantalla que usa el operador** (el panel
admin, el storefront/POS vía `POST /api/ordenes`, los botones de las vistas
custom), no una ruta paralela.

## Requisitos

- MongoDB local en `127.0.0.1:27017` con la BD `backend-loan` (un dump de prod/quality).
- Toolchain de test + Playwright instalado **sin persistir** (igual que el CI de unit):

```bash
cd backend
npm install --no-save --no-audit --no-fund jest@^29 ts-jest@^29 @types/jest@^29 @playwright/test@^1.49
npx playwright install chromium
```

> Política del repo: las deps de test/e2e NO van en `package.json`/`yarn.lock`
> (el deploy usa `yarn install --frozen-lockfile`). Se instalan por-run con `--no-save`.

## Correr

```bash
# Playwright levanta el backend (yarn dev) apuntando a la BD LOCAL y corre el seed.
yarn e2e
```

El `globalSetup` ejecuta `yarn e2e:seed`, que:
- crea (idempotente) el admin e2e, un proveedor y 3 productos `E2E-*`,
- borra artefactos de corridas previas y deja su stock en 0.

Nada de esto toca productos/órdenes reales: todo va sobre los `E2E-*`.

## Qué cubre cada spec

| Spec | Verifica |
|------|----------|
| `01-ajustes-traspasos` | Ajuste aplica 1 vez (lock), ciclo de vida, anulación con contra-asiento, delete bloqueado; traspaso MAIN→SHOWROOM y su reversa. |
| `02-recepcion-compra` | OC → recepción (lote en RECEPTION) → descuento de OC; anulación restaura stock+OC; compra facturada RECEPTION→MAIN con lote; sin doble cargo ni delete. |
| `03-transformacion` | Bulto→unidades hereda lote; **retry de `/execute` → 409** sin mover inventario. |
| `04-orden-venta` | Venta descarga (misma ruta que storefront/POS); **anular + eliminar repone 1 sola vez**; venta sin stock rechazada sin estado parcial. |
| `05-sugerido-compras` | El sugerido **resta las OCs en tránsito** (no vuelve a pedir lo ya pedido); columna "En Tránsito" en la vista. |

## Nota

Requiere un dump con los IDs de estado de orden hardcodeados del proyecto
(`Facturado`, `Anulado`) y una tasa de cambio activa (`exchange`). Un dump de
prod/quality los trae; una BD vacía no.
