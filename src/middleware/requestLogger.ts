import type { Request, Response, NextFunction } from "express";
import payload from "payload";

// Buffer en memoria + flush por lotes (insertMany directo, sin overhead de hooks Payload).
let buffer: any[] = [];
const FLUSH_EVERY_MS = 5000;
const FLUSH_AT = 50;

const LEVEL = process.env.REQUEST_LOG_LEVEL || "all"; // 'all' | 'writes'

// Rutas de ruido que no se registran (estáticos, bundle, HMR, y el propio monitor
// que hace polling cada 4s — auto-registrarse inundaría los logs y sesgaría métricas)
const SKIP_PREFIX = ["/assets", "/pos-assets", "/_next", "/favicon", "/admin", "/api/server-logs"];
const STATIC_EXT = /\.(js|css|map|png|jpe?g|gif|svg|ico|woff2?|ttf|webp|avif)$/i;

function shouldSkip(req: Request): boolean {
  const p = req.path || "";
  if (p.startsWith("/media")) return true; // archivos de media (GET)
  if (SKIP_PREFIX.some((s) => p.startsWith(s))) return true;
  if (STATIC_EXT.test(p)) return true;
  if (LEVEL === "writes" && req.method === "GET") return true;
  return false;
}

function actorOf(req: Request): { actorLabel: string; actorId?: string; actorCollection?: string; source: string } {
  const user = (req as any).user;
  if (user) {
    return {
      actorLabel: user.email || user.name || String(user.id),
      actorId: String(user.id),
      actorCollection: user.collection,
      source: user.collection === "admins" ? "admin" : "storefront",
    };
  }
  if (req.headers["x-a2-api-key"]) return { actorLabel: "A2 Softway", source: "a2" };
  const auth = String(req.headers.authorization || "");
  if (auth.startsWith("users API-Key")) return { actorLabel: "api-key", source: "api-key" };
  if (auth.startsWith("JWT ") || auth.startsWith("Bearer ")) return { actorLabel: "token", source: "storefront" };
  return { actorLabel: "anónimo", source: "anon" };
}

export function flushRequestLogs(): void {
  if (buffer.length === 0) return;
  const batch = buffer;
  buffer = [];
  try {
    const Model = (payload as any).collections?.["request-logs"]?.Model;
    if (!Model) { buffer = batch.concat(buffer); return; } // aún no listo; reintentar luego
    Model.collection.insertMany(batch, { ordered: false }).catch((e: any) =>
      console.error("[request-log] flush falló:", e?.message || e)
    );
  } catch (e: any) {
    console.error("[request-log] flush error:", e?.message || e);
  }
}

let started = false;
export function startRequestLogFlush(): void {
  if (started) return;
  started = true;
  setInterval(flushRequestLogs, FLUSH_EVERY_MS).unref?.();
}

// Middleware: no toca el stream (seguro con multer/500MB). Escribe en res.on('finish').
export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  if (shouldSkip(req)) return next();
  const start = Date.now();
  // originalUrl se preserva aunque el router recorte su mount path (req.path se altera al enrutar)
  const fullPath = (req.originalUrl || req.url || req.path || "").split("?")[0];
  res.on("finish", () => {
    try {
      const a = actorOf(req);
      const now = new Date();
      buffer.push({
        timestamp: now,
        createdAt: now,
        updatedAt: now,
        method: req.method,
        path: fullPath,
        statusCode: res.statusCode,
        durationMs: Date.now() - start,
        actorLabel: a.actorLabel,
        actorId: a.actorId,
        actorCollection: a.actorCollection,
        source: a.source,
        ip: req.ip || req.headers["x-forwarded-for"] || undefined,
        userAgent: req.headers["user-agent"],
        contentLength: Number(req.headers["content-length"]) || undefined,
      });
      if (buffer.length >= FLUSH_AT) flushRequestLogs();
    } catch {
      /* nunca romper la respuesta por logging */
    }
  });
  next();
}
