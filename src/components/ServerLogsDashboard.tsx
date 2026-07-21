import React, { useState, useEffect, useRef, useCallback } from "react";
import { DefaultTemplate } from "payload/components/templates";

const RANGES = ["1h", "6h", "24h", "7d"];
const STATUS_COLORS: Record<string, string> = { "2xx": "#2f9e44", "3xx": "#1971c2", "4xx": "#e8590c", "5xx": "#e03131" };

// minWidth:0 permite que la tarjeta encoja dentro de grid/flex (si no, el contenido
// ancho la infla); overflowX:auto contiene tablas/pre anchos SIN romper la página.
const card: React.CSSProperties = { background: "#fff", color: "#1f2937", border: "1px solid #e5e5e5", borderRadius: 8, padding: 16, boxShadow: "0 1px 3px rgba(0,0,0,0.04)", minWidth: 0, overflowX: "auto", boxSizing: "border-box" };
const th: React.CSSProperties = { padding: "8px 10px", textAlign: "left", borderBottom: "2px solid #eee", fontSize: 12, color: "#666", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 10px", borderBottom: "1px solid #f0f0f0", fontSize: 13, wordBreak: "break-word" };

const ServerLogsDashboard: React.FC = () => {
  const [range, setRange] = useState("24h");
  const [metrics, setMetrics] = useState<any>(null);
  const [tail, setTail] = useState<any[]>([]);
  const [consoleLogs, setConsoleLogs] = useState<Record<string, string[]>>({});
  const [tab, setTab] = useState<"dashboard" | "tail" | "console">("dashboard");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const lastTs = useRef<string | null>(null);

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/server-logs/metrics?range=${range}`, { credentials: "include" });
      if (res.status === 401 || res.status === 403) { setError("Acceso solo para super administradores."); setMetrics(null); return; }
      if (res.ok) { setMetrics(await res.json()); setError(null); }
    } catch (e: any) { setError(e?.message || "error"); }
    setLoading(false);
  }, [range]);

  const loadTail = useCallback(async () => {
    try {
      const since = lastTs.current ? `&since=${encodeURIComponent(lastTs.current)}` : "";
      const res = await fetch(`/api/server-logs/tail?limit=50${since}`, { credentials: "include" });
      if (!res.ok) return;
      const data = await res.json();
      if (data.docs?.length) {
        lastTs.current = data.docs[0].timestamp;
        setTail((prev) => [...data.docs, ...prev].slice(0, 200));
      }
    } catch { /* noop */ }
  }, []);

  const loadConsole = useCallback(async () => {
    try {
      const res = await fetch(`/api/server-logs/console?lines=200`, { credentials: "include" });
      if (res.ok) setConsoleLogs((await res.json()).logs || {});
    } catch { /* noop */ }
  }, []);

  useEffect(() => { loadMetrics(); }, [loadMetrics]);
  useEffect(() => { if (tab === "console") loadConsole(); }, [tab, loadConsole]);

  // auto-refresh
  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(() => {
      if (tab === "dashboard") loadMetrics();
      else if (tab === "tail") loadTail();
      else if (tab === "console") loadConsole();
    }, 4000);
    return () => clearInterval(id);
  }, [autoRefresh, tab, loadMetrics, loadTail, loadConsole]);

  const maxCount = metrics ? Math.max(1, ...metrics.series.map((s: any) => s.count)) : 1;
  const statusTotal = metrics ? Object.values(metrics.statusDist).reduce((a: number, b: any) => a + b, 0) as number : 0;

  return (
    <DefaultTemplate>
    <div style={{ padding: 32, fontFamily: "sans-serif", background: "#f7f7f8", color: "#1f2937", maxWidth: "100%", overflowX: "hidden", boxSizing: "border-box" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20, flexWrap: "wrap", gap: 12 }}>
        <h1 style={{ margin: 0 }}>📈 Monitor del servidor</h1>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {["dashboard", "tail", "console"].map((t) => (
            <button key={t} onClick={() => setTab(t as any)} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #ddd", background: tab === t ? "#000" : "#fff", color: tab === t ? "#fff" : "#333", cursor: "pointer", textTransform: "capitalize" }}>{t === "tail" ? "En vivo" : t === "console" ? "Consola (pm2)" : "Dashboard"}</button>
          ))}
          <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 13, marginLeft: 8 }}>
            <input type="checkbox" checked={autoRefresh} onChange={(e) => setAutoRefresh(e.target.checked)} /> auto 4s
          </label>
        </div>
      </div>

      {error && <div style={{ ...card, borderColor: "#e03131", color: "#e03131" }}>{error}</div>}

      {!error && tab === "dashboard" && metrics && (
        <>
          <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
            {RANGES.map((r) => (
              <button key={r} onClick={() => setRange(r)} style={{ padding: "6px 14px", borderRadius: 6, border: "1px solid #ddd", background: range === r ? "#1971c2" : "#fff", color: range === r ? "#fff" : "#333", cursor: "pointer" }}>{r}</button>
            ))}
            {loading && <span style={{ alignSelf: "center", color: "#999", fontSize: 13 }}>actualizando…</span>}
          </div>

          {/* KPIs */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 12, marginBottom: 16 }}>
            <div style={card}><div style={{ color: "#666", fontSize: 12 }}>Peticiones ({range})</div><div style={{ fontSize: 28, fontWeight: 700 }}>{metrics.total.toLocaleString()}</div></div>
            <div style={card}><div style={{ color: "#666", fontSize: 12 }}>Errores (4xx+5xx)</div><div style={{ fontSize: 28, fontWeight: 700, color: "#e8590c" }}>{((metrics.statusDist["4xx"] || 0) + (metrics.statusDist["5xx"] || 0)).toLocaleString()}</div></div>
            <div style={card}><div style={{ color: "#666", fontSize: 12 }}>Latencia p50 / p95 / p99</div><div style={{ fontSize: 22, fontWeight: 700 }}>{metrics.latency.p50} / {metrics.latency.p95} / {metrics.latency.p99} <span style={{ fontSize: 13, fontWeight: 400 }}>ms</span></div></div>
          </div>

          {/* Serie temporal */}
          <div style={{ ...card, marginBottom: 16 }}>
            <div style={{ fontSize: 13, color: "#666", marginBottom: 8 }}>Peticiones en el tiempo (rojo = errores)</div>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 120 }}>
              {metrics.series.length === 0 && <span style={{ color: "#999" }}>sin datos</span>}
              {metrics.series.map((s: any, i: number) => (
                <div key={i} title={`${new Date(s.t).toLocaleString()}: ${s.count} (${s.errors} err)`} style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "flex-end", height: "100%" }}>
                  <div style={{ background: "#e03131", height: `${(s.errors / maxCount) * 100}%` }} />
                  <div style={{ background: "#1971c2", height: `${((s.count - s.errors) / maxCount) * 100}%` }} />
                </div>
              ))}
            </div>
          </div>

          {/* Status distribution */}
          <div style={{ ...card, marginBottom: 16 }}>
            <div style={{ fontSize: 13, color: "#666", marginBottom: 8 }}>Códigos de estado</div>
            <div style={{ display: "flex", height: 24, borderRadius: 4, overflow: "hidden" }}>
              {["2xx", "3xx", "4xx", "5xx"].map((k) => {
                const v = metrics.statusDist[k] || 0;
                return v ? <div key={k} title={`${k}: ${v}`} style={{ width: `${(v / statusTotal) * 100}%`, background: STATUS_COLORS[k] }} /> : null;
              })}
            </div>
            <div style={{ display: "flex", gap: 16, marginTop: 8, fontSize: 12 }}>
              {["2xx", "3xx", "4xx", "5xx"].map((k) => (
                <span key={k} style={{ color: STATUS_COLORS[k] }}>■ {k}: {metrics.statusDist[k] || 0}</span>
              ))}
            </div>
          </div>

          {/* Tablas */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: 16 }}>
            <div style={card}>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>Top rutas</div>
              <table style={{ width: "100%", borderCollapse: "collapse" }}><tbody>
                {metrics.topPaths.map((p: any, i: number) => (<tr key={i}><td style={td}>{p.path}</td><td style={{ ...td, textAlign: "right", fontWeight: 600 }}>{p.count}</td></tr>))}
              </tbody></table>
            </div>
            <div style={card}>
              <div style={{ fontWeight: 600, marginBottom: 8, color: "#e03131" }}>Errores recientes</div>
              <table style={{ width: "100%", borderCollapse: "collapse" }}><tbody>
                {metrics.topErrors.length === 0 && <tr><td style={td}>sin errores 🎉</td></tr>}
                {metrics.topErrors.map((e: any, i: number) => (<tr key={i}><td style={td}><b>{e.status}</b> {e.path}</td><td style={{ ...td, textAlign: "right", fontWeight: 600 }}>{e.count}</td></tr>))}
              </tbody></table>
            </div>
            <div style={card}>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>Por origen</div>
              <table style={{ width: "100%", borderCollapse: "collapse" }}><tbody>
                {metrics.bySource.map((s: any, i: number) => (<tr key={i}><td style={td}>{s.source || "—"}</td><td style={{ ...td, textAlign: "right", fontWeight: 600 }}>{s.count}</td></tr>))}
              </tbody></table>
            </div>
          </div>
        </>
      )}

      {!error && tab === "tail" && (
        <div style={card}>
          <div style={{ fontSize: 13, color: "#666", marginBottom: 8 }}>Peticiones en vivo (polling 4s{autoRefresh ? "" : " — pausado"})</div>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><th style={th}>Hora</th><th style={th}>Método</th><th style={th}>Ruta</th><th style={th}>Estado</th><th style={th}>ms</th><th style={th}>Actor</th></tr></thead>
            <tbody>
              {tail.length === 0 && <tr><td style={td} colSpan={6}>esperando peticiones…</td></tr>}
              {tail.map((r, i) => (
                <tr key={i}>
                  <td style={td}>{new Date(r.timestamp).toLocaleTimeString()}</td>
                  <td style={td}>{r.method}</td>
                  <td style={{ ...td, fontFamily: "monospace" }}>{r.path}</td>
                  <td style={{ ...td, fontWeight: 700, color: r.statusCode >= 500 ? "#e03131" : r.statusCode >= 400 ? "#e8590c" : "#2f9e44" }}>{r.statusCode}</td>
                  <td style={td}>{r.durationMs}</td>
                  <td style={td}>{r.actorLabel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!error && tab === "console" && (
        <div style={{ display: "grid", gap: 16 }}>
          {Object.entries(consoleLogs).map(([file, ls]) => (
            <div key={file} style={card}>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>{file}</div>
              <pre style={{ background: "#0d1117", color: "#c9d1d9", padding: 12, borderRadius: 6, overflow: "auto", maxHeight: 400, maxWidth: "100%", fontSize: 12, margin: 0, boxSizing: "border-box" }}>{(ls || []).join("\n")}</pre>
            </div>
          ))}
        </div>
      )}
    </div>
    </DefaultTemplate>
  );
};

export default ServerLogsDashboard;
