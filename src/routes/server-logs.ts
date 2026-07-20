import express, { Request, Response } from "express";
import payload from "payload";
import fs from "fs";
import path from "path";
import { requireSuperAdmin } from "../access/middleware";

const router = express.Router();
router.use(requireSuperAdmin);

const RANGES: Record<string, { ms: number; bucketMs: number }> = {
  "1h": { ms: 3600e3, bucketMs: 60e3 }, // por minuto
  "6h": { ms: 6 * 3600e3, bucketMs: 5 * 60e3 }, // cada 5 min
  "24h": { ms: 24 * 3600e3, bucketMs: 3600e3 }, // por hora
  "7d": { ms: 7 * 24 * 3600e3, bucketMs: 6 * 3600e3 }, // cada 6h
};

function model() {
  return (payload as any).collections?.["request-logs"]?.Model;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

// GET /api/server-logs/metrics?range=1h|6h|24h|7d
router.get("/metrics", async (req: Request, res: Response) => {
  try {
    const M = model();
    if (!M) return res.status(503).json({ error: "logs no disponibles" });
    const range = (req.query.range as string) in RANGES ? (req.query.range as string) : "24h";
    const { ms, bucketMs } = RANGES[range];
    const since = new Date(Date.now() - ms);
    const match = { timestamp: { $gte: since } };

    const [series, statusDist, topPaths, topErrors, bySource, latencyDocs, total] = await Promise.all([
      M.aggregate([
        { $match: match },
        { $group: { _id: { $subtract: [{ $toLong: "$timestamp" }, { $mod: [{ $toLong: "$timestamp" }, bucketMs] }] }, count: { $sum: 1 }, errors: { $sum: { $cond: [{ $gte: ["$statusCode", 400] }, 1, 0] } } } },
        { $sort: { _id: 1 } },
      ]),
      M.aggregate([
        { $match: match },
        { $group: { _id: { $switch: { branches: [
          { case: { $gte: ["$statusCode", 500] }, then: "5xx" },
          { case: { $gte: ["$statusCode", 400] }, then: "4xx" },
          { case: { $gte: ["$statusCode", 300] }, then: "3xx" },
        ], default: "2xx" } }, count: { $sum: 1 } } },
      ]),
      M.aggregate([{ $match: match }, { $group: { _id: "$path", count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 10 }]),
      M.aggregate([{ $match: { ...match, statusCode: { $gte: 400 } } }, { $group: { _id: { path: "$path", status: "$statusCode" }, count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 10 }]),
      M.aggregate([{ $match: match }, { $group: { _id: "$source", count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
      M.find(match, { durationMs: 1, _id: 0 }).lean(),
      M.countDocuments(match),
    ]);

    const durations = (latencyDocs as any[]).map((d) => Number(d.durationMs) || 0).sort((a, b) => a - b);

    res.json({
      range,
      bucketMs,
      total,
      series: (series as any[]).map((s) => ({ t: s._id, count: s.count, errors: s.errors })),
      statusDist: (statusDist as any[]).reduce((o, s) => ({ ...o, [s._id]: s.count }), {}),
      latency: { p50: percentile(durations, 50), p95: percentile(durations, 95), p99: percentile(durations, 99) },
      topPaths: (topPaths as any[]).map((p) => ({ path: p._id, count: p.count })),
      topErrors: (topErrors as any[]).map((e) => ({ path: e._id.path, status: e._id.status, count: e.count })),
      bySource: (bySource as any[]).map((s) => ({ source: s._id, count: s.count })),
    });
  } catch (e: any) {
    console.error("[server-logs] metrics:", e?.message || e);
    res.status(500).json({ error: e?.message || "error" });
  }
});

// GET /api/server-logs/tail?since=<ISO>&limit=50 — últimas peticiones (live tail)
router.get("/tail", async (req: Request, res: Response) => {
  try {
    const M = model();
    if (!M) return res.status(503).json({ error: "logs no disponibles" });
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const q: any = {};
    if (req.query.since) q.timestamp = { $gt: new Date(String(req.query.since)) };
    const docs = await M.find(q).sort({ timestamp: -1 }).limit(limit).lean();
    res.json({ docs });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "error" });
  }
});

// GET /api/server-logs/console?lines=200 — últimas líneas de los logs pm2 (stdout+stderr)
router.get("/console", async (req: Request, res: Response) => {
  try {
    const lines = Math.min(Number(req.query.lines) || 200, 1000);
    const dir = path.join(process.env.HOME || "/root", ".pm2", "logs");
    const files = ["backend-out.log", "backend-error.log"];
    const out: Record<string, string[]> = {};
    for (const f of files) {
      const fp = path.join(dir, f);
      try {
        const content = fs.readFileSync(fp, "utf8");
        out[f] = content.split("\n").slice(-lines);
      } catch {
        out[f] = [`(no disponible: ${fp})`];
      }
    }
    res.json({ dir, logs: out });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "error" });
  }
});

export default router;
