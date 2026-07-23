import payload from "payload";
import type { CollectionConfig } from "payload/types";

// Campos que NUNCA se auditan (secretos)
const SENSITIVE = new Set([
  "password", "salt", "hash", "apiKey", "verificationToken",
  "resetPasswordToken", "resetPasswordExpiration", "_verificationToken",
]);
// Campos de ruido que se ignoran en el diff
const IGNORE = new Set(["updatedAt", "createdAt", "id", "_id", "__v", "loginAttempts", "lockUntil"]);

// Colecciones que NO se auditan (recursión / ruido / ya trazadas por Kardex)
export const AUDIT_EXCLUDED = new Set([
  "audit-logs", "request-logs", "agent-conversations", "media",
  "inventory-movements", // ledger propio (Kardex) ya registra user + referencia
]);

const MAX_FIELD_CHARS = 5000; // ponytail: corta valores enormes (JSON de relaciones profundas)

function safeVal(v: any): any {
  try {
    const s = JSON.stringify(v);
    if (s && s.length > MAX_FIELD_CHARS) return `[valor grande omitido: ${s.length} chars]`;
    return v ?? null;
  } catch {
    return "[no serializable]";
  }
}

// Normaliza relaciones a IDs para evitar falsos cambios (previousDoc trae IDs,
// doc puede venir poblado). Reduce el ruido del diff.
function normId(v: any): any {
  if (v === null || v === undefined) return v;
  if (Array.isArray(v)) return v.map(normId);
  if (typeof v === "object") {
    if ("relationTo" in v && "value" in v) return { relationTo: v.relationTo, value: normId(v.value) };
    if ("id" in v) return v.id; // relación poblada → su id
    return v; // objeto plano (campo json/group) → comparar tal cual
  }
  return v;
}

// Diff superficial: campos cambiados entre previousDoc y doc (comparando normalizado)
function computeDiff(prev: any, next: any): Record<string, { before: any; after: any }> {
  const out: Record<string, { before: any; after: any }> = {};
  const keys = Array.from(new Set(Object.keys(prev || {}).concat(Object.keys(next || {}))));
  for (const k of keys) {
    if (IGNORE.has(k) || SENSITIVE.has(k)) continue;
    const a = normId(prev ? prev[k] : undefined);
    const b = normId(next ? next[k] : undefined);
    if (JSON.stringify(a) !== JSON.stringify(b)) out[k] = { before: safeVal(a), after: safeVal(b) };
  }
  return out;
}

function resolveActor(req: any): { actorId?: string; actorCollection?: string; actorLabel: string; source: string } {
  const user = req?.user;
  let source = "api";
  if (req?.headers?.["x-a2-api-key"]) source = "a2_sync";
  else if (req?.payloadAPI === "local") source = "custom_route";
  if (!user) return { actorLabel: source === "a2-sync" ? "A2 Softway" : "sistema", source: source === "api" ? "system" : source };
  const label = user.email || user.name || String(user.id);
  return { actorId: String(user.id), actorCollection: user.collection, actorLabel: label, source };
}

// Escribe un registro de auditoría. Fire-and-forget: un fallo aquí JAMÁS rompe la operación.
export function logAudit(entry: {
  collectionSlug: string;
  docId?: string;
  operation: "create" | "update" | "delete" | "login";
  req?: any;
  changes?: Record<string, any>;
  docSnapshot?: any;
  sourceOverride?: string;
  // En afterLogin req.user aún no está poblado; se pasa el actor explícito.
  actorOverride?: { id?: string; collection?: string; label?: string };
}): void {
  try {
    const actor = entry.actorOverride
      ? {
          actorId: entry.actorOverride.id,
          actorCollection: entry.actorOverride.collection,
          actorLabel: entry.actorOverride.label || entry.actorOverride.id || "?",
          source: resolveActor(entry.req).source,
        }
      : resolveActor(entry.req);
    const summary = `${entry.operation} ${entry.collectionSlug}${entry.docId ? " #" + entry.docId : ""} · ${actor.actorLabel}`;
    payload
      .create({
        collection: "audit-logs",
        overrideAccess: true,
        data: {
          timestamp: new Date().toISOString(),
          summary,
          collectionSlug: entry.collectionSlug,
          docId: entry.docId ? String(entry.docId) : undefined,
          operation: entry.operation,
          actorLabel: actor.actorLabel,
          actorId: actor.actorId,
          actorCollection: actor.actorCollection,
          source: entry.sourceOverride || actor.source,
          changes: entry.changes,
          docSnapshot: entry.docSnapshot,
        } as any,
      })
      .catch((e) => console.error("[audit] no se pudo registrar:", e?.message || e));
  } catch (e: any) {
    console.error("[audit] error sincrónico:", e?.message || e);
  }
}

// Hooks de auditoría para una colección
function auditHooksFor(slug: string) {
  return {
    // Detecta campos sensibles en el input (no aparecen en doc/previousDoc, p.ej. password)
    // para poder auditar QUE cambiaron, sin el valor.
    beforeChange: async ({ data, req }: any) => {
      const sens = Object.keys(data || {}).filter((k) => SENSITIVE.has(k));
      if (sens.length && req) req.__auditSensitive = sens;
      return data;
    },
    afterChange: async ({ doc, previousDoc, operation, req }: any) => {
      const changes = operation === "create" ? computeDiff({}, doc) : computeDiff(previousDoc, doc);
      // Campos sensibles tocados → registrar enmascarados (nunca el valor)
      for (const f of (req?.__auditSensitive as string[] | undefined) || []) {
        changes[f] = { before: "***", after: "***" };
      }
      if (Object.keys(changes).length === 0) return doc; // sin cambios reales → no registrar
      logAudit({ collectionSlug: slug, docId: doc?.id, operation, req, changes });
      return doc;
    },
    afterDelete: async ({ doc, req, id }: any) => {
      logAudit({ collectionSlug: slug, docId: id ?? doc?.id, operation: "delete", req, docSnapshot: safeVal(doc) });
      return doc;
    },
    // Registra el inicio de sesión. Se dispara para CUALQUIER camino que use
    // payload.login (panel nativo y el login unificado del front /api/auth, que llama
    // payload.login por colección). En afterLogin req.user aún no está, por eso el actor
    // se pasa explícito.
    afterLogin: async ({ user, req }: any) => {
      if (!user) return;
      logAudit({
        collectionSlug: slug,
        docId: String(user.id),
        operation: "login",
        req,
        actorOverride: { id: String(user.id), collection: slug, label: user.email || user.name || String(user.id) },
      });
    },
  };
}

// Inyecta los hooks de auditoría en cada colección (excepto las excluidas),
// concatenando con los hooks existentes. Un solo punto — no toca los ~40 archivos.
export function withAuditHooks(collections: CollectionConfig[]): CollectionConfig[] {
  return collections.map((col) => {
    if (AUDIT_EXCLUDED.has(col.slug)) return col;
    const audit = auditHooksFor(col.slug);
    const h = col.hooks || {};
    const hooks: any = {
      ...h,
      beforeChange: [...(h.beforeChange || []), audit.beforeChange],
      afterChange: [...(h.afterChange || []), audit.afterChange],
      afterDelete: [...(h.afterDelete || []), audit.afterDelete],
    };
    // afterLogin solo existe en colecciones de autenticación (admins, users,
    // vendedores, supervisores). Payload no lo dispara en las demás.
    if ((col as any).auth) {
      hooks.afterLogin = [...(h.afterLogin || []), audit.afterLogin];
    }
    return { ...col, hooks };
  });
}
