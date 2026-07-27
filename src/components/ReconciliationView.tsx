import React, { useState } from 'react';

// Pantalla de Reconciliación de Inventario: llama a /api/inventory-fix/scan y muestra
// los productos cuyo stock maestro no cuadra con el Kardex o con la suma de lotes.
// Drill-down: cada producto expande sus movimientos (/api/inventory-fix/product/:id)
// para ver el origen de la diferencia. Corregir recalcula el maestro desde el Kardex.

const WH = ['MAIN', 'RECEPTION', 'SHOWROOM', 'DAMAGED'] as const;
const WH_LABEL: Record<string, string> = { MAIN: 'Sala', RECEPTION: 'Recep', SHOWROOM: 'Show', DAMAGED: 'Merma' };
const TYPE_LABEL: Record<string, string> = {
  WAREHOUSE_MISMATCH: 'Maestro ≠ Kardex',
  LOT_MISMATCH: 'Maestro ≠ Lotes',
};

const fmtDate = (d: string) => { try { return new Date(d).toLocaleString(); } catch { return d; } };

const ReconciliationView: React.FC = () => {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [scanned, setScanned] = useState<number | null>(null);
  const [msg, setMsg] = useState('');
  const [fixing, setFixing] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [movs, setMovs] = useState<Record<string, any[]>>({});
  const [loadingMovs, setLoadingMovs] = useState<string | null>(null);

  const scan = async () => {
    setLoading(true); setMsg(''); setExpanded(null);
    try {
      const res = await fetch('/api/inventory-fix/scan');
      if (!res.ok) throw new Error(`Error ${res.status}`);
      const data = await res.json();
      setItems(data.inconsistencies || []);
      setScanned(data.count ?? (data.inconsistencies || []).length);
    } catch (e: any) {
      setMsg(`No se pudo escanear: ${e.message}`);
    } finally {
      setLoading(false);
    }
  };

  // Drill-down: carga (y cachea) los movimientos del producto para ver el detalle.
  const toggleDetail = async (id: string) => {
    if (expanded === id) { setExpanded(null); return; }
    setExpanded(id);
    if (movs[id]) return;
    setLoadingMovs(id);
    try {
      const res = await fetch(`/api/inventory-fix/product/${id}`);
      const data = await res.json();
      setMovs((m) => ({ ...m, [id]: data.movements || [] }));
    } catch {
      setMovs((m) => ({ ...m, [id]: [] }));
    } finally {
      setLoadingMovs(null);
    }
  };

  const fix = async (ids: string[]) => {
    if (!ids.length) return;
    if (!window.confirm(`Recalcular el stock maestro desde el Kardex para ${ids.length} producto(s)?`)) return;
    setFixing(ids.join(','));
    try {
      const res = await fetch('/api/inventory-fix/bulk-fix', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productIds: ids }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
      setMsg(`Corregidos ${data.fixedCount ?? ids.length} producto(s). Re-escaneando...`);
      await scan();
    } catch (e: any) {
      setMsg(`No se pudo corregir: ${e.message}`);
    } finally {
      setFixing(null);
    }
  };

  const cell = (v: number, bad: boolean) => (
    <td style={{ padding: 8, textAlign: 'right', color: bad ? '#c92a2a' : undefined, fontWeight: bad ? 700 : 400 }}>{v}</td>
  );

  return (
    <div style={{ padding: 24, maxWidth: 1150, margin: '0 auto' }}>
      <h1 style={{ marginBottom: 4 }}>Reconciliación de Inventario</h1>
      <p style={{ color: '#888', marginTop: 0 }}>
        Compara el stock maestro contra el Kardex (movimientos) y la suma de lotes. Un descuadre
        indica desincronización. Click en un producto para ver sus movimientos.
      </p>

      <div style={{ display: 'flex', gap: 12, alignItems: 'center', margin: '16px 0' }}>
        <button onClick={scan} disabled={loading}
          style={{ padding: '10px 18px', background: '#1c7ed6', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', opacity: loading ? 0.6 : 1 }}>
          {loading ? 'Escaneando…' : 'Escanear inventario'}
        </button>
        {items.length > 0 && (
          <button onClick={() => fix(items.map((i) => i.id))} disabled={!!fixing}
            style={{ padding: '10px 18px', background: '#e8590c', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' }}>
            Corregir todos ({items.length})
          </button>
        )}
        {scanned !== null && (
          <span style={{ fontWeight: 600, color: scanned === 0 ? '#2b8a3e' : '#e8590c' }}>
            {scanned === 0 ? '✓ Inventario consistente' : `⚠ ${scanned} producto(s) con descuadre`}
          </span>
        )}
      </div>

      {msg && <div style={{ padding: 10, background: '#fff9db', border: '1px solid #ffe066', borderRadius: 6, marginBottom: 12 }}>{msg}</div>}

      {items.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '2px solid #eee' }}>
                <th style={{ padding: 8 }}>Producto</th>
                <th style={{ padding: 8 }}>Tipo</th>
                <th style={{ padding: 8 }}>Almacén</th>
                <th style={{ padding: 8, textAlign: 'right' }}>Maestro</th>
                <th style={{ padding: 8, textAlign: 'right' }}>Kardex</th>
                <th style={{ padding: 8, textAlign: 'right' }}>Lotes</th>
                <th style={{ padding: 8 }}>Acción</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const rows = WH.filter((w) => {
                  const m = it.masterData?.[w] ?? 0, k = it.kardexData?.[w] ?? 0, l = it.lotData?.[w] ?? 0;
                  return !(m === 0 && k === 0 && l === 0); // ocultar almacenes vacíos
                });
                const shown = rows.length > 0 ? rows : (['MAIN'] as unknown as typeof WH[number][]);
                const isOpen = expanded === it.id;
                return (
                  <React.Fragment key={it.id}>
                    {shown.map((w, idx) => {
                      const m = it.masterData?.[w] ?? 0, k = it.kardexData?.[w] ?? 0, l = it.lotData?.[w] ?? 0;
                      return (
                        <tr key={it.id + w} style={{ borderBottom: idx === shown.length - 1 ? '1px solid #e5e5e5' : '1px solid #f6f6f6', background: (m !== k || m !== l) ? 'rgba(232,89,12,0.06)' : undefined }}>
                          {idx === 0 && (
                            <td rowSpan={shown.length} style={{ padding: 8, verticalAlign: 'top', cursor: 'pointer' }} onClick={() => toggleDetail(it.id)}>
                              <span style={{ marginRight: 6 }}>{isOpen ? '▾' : '▸'}</span>
                              <strong>{it.title}</strong><br /><small style={{ color: '#888' }}>{it.sku}</small>
                              {it.hasNegativeLot && <div style={{ color: '#c92a2a', fontSize: 11 }}>lote negativo</div>}
                            </td>
                          )}
                          {idx === 0 && <td rowSpan={shown.length} style={{ padding: 8, verticalAlign: 'top' }}>{TYPE_LABEL[it.type] || it.type}</td>}
                          <td style={{ padding: 8 }}>{WH_LABEL[w]}</td>
                          {cell(m, false)}
                          {cell(k, m !== k)}
                          {cell(l, m !== l)}
                          {idx === 0 && (
                            <td rowSpan={shown.length} style={{ padding: 8, verticalAlign: 'top' }}>
                              <button onClick={() => fix([it.id])} disabled={!!fixing}
                                style={{ padding: '6px 10px', background: '#fff', border: '1px solid #1c7ed6', color: '#1c7ed6', borderRadius: 4, cursor: 'pointer' }}>
                                Corregir
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                    {isOpen && (
                      <tr>
                        <td colSpan={7} style={{ padding: 0, background: '#fafafa' }}>
                          <div style={{ padding: 12 }}>
                            <strong style={{ fontSize: 12 }}>Movimientos (Kardex) de {it.sku}</strong>
                            {loadingMovs === it.id && <span style={{ color: '#888', marginLeft: 8 }}>cargando…</span>}
                            {movs[it.id] && (
                              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginTop: 6 }}>
                                <thead>
                                  <tr style={{ textAlign: 'left', color: '#666' }}>
                                    <th style={{ padding: 4 }}>#</th>
                                    <th style={{ padding: 4 }}>Fecha</th>
                                    <th style={{ padding: 4 }}>Tipo</th>
                                    <th style={{ padding: 4 }}>Concepto</th>
                                    <th style={{ padding: 4 }}>Almacén</th>
                                    <th style={{ padding: 4, textAlign: 'right' }}>Cant.</th>
                                    <th style={{ padding: 4, textAlign: 'right' }}>Prev→Nuevo</th>
                                    <th style={{ padding: 4 }}>Referencia</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {movs[it.id].length === 0 && <tr><td colSpan={8} style={{ padding: 8, color: '#999' }}>Sin movimientos.</td></tr>}
                                  {movs[it.id].map((mv: any, i: number) => (
                                    <tr key={mv.id || i} style={{ borderTop: '1px solid #eee' }}>
                                      <td style={{ padding: 4 }}>{mv.sequenceNumber ?? ''}</td>
                                      <td style={{ padding: 4 }}>{fmtDate(mv.createdAt)}</td>
                                      <td style={{ padding: 4, color: mv.type === 'in' ? '#2b8a3e' : '#c92a2a' }}>{mv.type}</td>
                                      <td style={{ padding: 4 }}>{mv.concept}</td>
                                      <td style={{ padding: 4 }}>{mv.warehouse}</td>
                                      <td style={{ padding: 4, textAlign: 'right' }}>{mv.quantity}</td>
                                      <td style={{ padding: 4, textAlign: 'right', color: '#888' }}>{mv.previousStock}→{mv.newStock}</td>
                                      <td style={{ padding: 4, color: '#888' }}>{mv.referenceDocument}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
          <p style={{ color: '#888', fontSize: 12, marginTop: 8 }}>
            "Corregir" recalcula el stock maestro desde el Kardex (fuente autoritativa). Un descuadre
            de lotes puede requerir además regularizar lotes en la pantalla de lotes.
          </p>
        </div>
      )}
    </div>
  );
};

export default ReconciliationView;
