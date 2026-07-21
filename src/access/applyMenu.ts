import type { CollectionConfig } from "payload/types";
import { hiddenByResource } from "./index";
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
        hidden: hiddenByResource(resource),
      },
    };
  });
}
