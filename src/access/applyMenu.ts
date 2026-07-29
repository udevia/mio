import type { CollectionConfig } from "payload/types";
import { hiddenByResource, RBAC_ENABLED } from "./index";
import { COLLECTION_RESOURCE, RESOURCE_GROUP } from "./screens";

// Transform central: asigna group + hidden del menú a cada colección según su recurso
// (registro SCREENS). Fuente única — no hay flags de menú per-colección. Ver
// PLAN-MATRIZ-ACCESO.md. Colecciones sin recurso mapeado quedan intactas.
export function withMenuVisibility(cols: CollectionConfig[]): CollectionConfig[] {
  return cols.map((c) => {
    const resource = COLLECTION_RESOURCE[c.slug];
    if (!resource) return c;
    return {
      ...c,
      admin: {
        ...(c.admin || {}),
        group: RESOURCE_GROUP[resource],
        // Con RBAC apagado `hiddenByResource` no oculta nada; se sigue usando para no
        // duplicar la lógica al reactivarlo. Excepción: `roles` se oculta, porque la
        // matriz de permisos no gatea nada en este release y editarla confunde.
        hidden: !RBAC_ENABLED && c.slug === "roles" ? () => true : hiddenByResource(resource),
      },
    };
  });
}
