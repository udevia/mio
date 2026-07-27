import React, { useState } from 'react';

// Pantalla de Reconciliación de Inventario: llama a /api/inventory-fix/scan y muestra
// los productos cuyo stock maestro no cuadra con el Kardex o con la suma de lotes.
// Permite corregir el maestro (recalcularlo desde el Kardex) por producto o en lote.

const WH = ['main', 'rec', 'show', 'dam'] as const;
const WH_LOT: Record<string, string> = { main: 'MAIN', rec: 'RECEPTION', show: 'SHOWROOM', dam: 'DAMAGED' };
const WH_LABEL: Record<string, string> = { main: 'Sala', rec: 'Recep', show: 'Show', dam: 'Merma' };

const TYPE_LABEL: Record<string, string> = {
  WAREHOUSE_MISMATCH: 'Maestro ≠ Kardex',
  LOT_MISMATCH: 'Maestro ≠ Lotes',
  FRACTURA: 'Fractura de secuencia',
};

const ReconciliationView: React.FC = () => {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [scanned, setScanned] = useState<number | null>(null);
  const [msg, setMsg] = useState('');
  const [fixing, setFixing] = useState<string | null>(null);

  const scan = async () => {
    setLoading(true); setMsg('');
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

  return (
    <div style={{ padding: 24, maxWidth: 1100, margin: '0 auto' }}>
      <h1 style={{ marginBottom: 4 }}>Reconciliación de Inventario</h1>
      <p style={{ color: '#888', marginTop: 0 }}>
        Compara el stock maestro de cada producto contra el Kardex (movimientos) y la suma de lotes.
        Un descuadre indica que el inventario se desincronizó y requiere corrección.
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
              {items.map((it) => (
                <React.Fragment key={it.id}>
                  {WH.map((w, idx) => {
                    const master = it.masterData?.[w] ?? 0;
                    const kardex = it.kardexData?.[w] ?? 0;
                    const lot = it.lotData?.[WH_LOT[w]] ?? 0;
                    const bad = master !== kardex || master !== lot;
                    if (!bad && master === 0 && kardex === 0 && lot === 0) return null;
                    return (
                      <tr key={it.id + w} style={{ borderBottom: '1px solid #f4f4f4', background: bad ? 'rgba(232,89,12,0.06)' : undefined }}>
                        {idx === 0 && (
                          <td rowSpan={4} style={{ padding: 8, verticalAlign: 'top' }}>
                            <strong>{it.title}</strong><br /><small style={{ color: '#888' }}>{it.sku}</small>
                            {it.hasNegativeLot && <div style={{ color: '#c92a2a', fontSize: 11 }}>lote negativo</div>}
                          </td>
                        )}
                        {idx === 0 && <td rowSpan={4} style={{ padding: 8, verticalAlign: 'top' }}>{TYPE_LABEL[it.type] || it.type}</td>}
                        <td style={{ padding: 8 }}>{WH_LABEL[w]}</td>
                        <td style={{ padding: 8, textAlign: 'right' }}>{master}</td>
                        <td style={{ padding: 8, textAlign: 'right', color: master !== kardex ? '#c92a2a' : undefined }}>{kardex}</td>
                        <td style={{ padding: 8, textAlign: 'right', color: master !== lot ? '#c92a2a' : undefined }}>{lot}</td>
                        {idx === 0 && (
                          <td rowSpan={4} style={{ padding: 8, verticalAlign: 'top' }}>
                            <button onClick={() => fix([it.id])} disabled={!!fixing}
                              style={{ padding: '6px 10px', background: '#fff', border: '1px solid #1c7ed6', color: '#1c7ed6', borderRadius: 4, cursor: 'pointer' }}>
                              Corregir
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))}
            </tbody>
          </table>
          <p style={{ color: '#888', fontSize: 12, marginTop: 8 }}>
            "Corregir" recalcula el stock maestro desde el Kardex (fuente autoritativa del ledger).
            Un descuadre de lotes puede requerir además regularizar lotes en la pantalla de lotes.
          </p>
        </div>
      )}
    </div>
  );
};

export default ReconciliationView;
