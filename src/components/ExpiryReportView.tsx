import React, { useState, useEffect, useMemo } from 'react';

// Mapeo en español para los almacenes
const WAREHOUSE_LABELS: Record<string, string> = {
  MAIN: 'Sala de Ventas',
  RECEPTION: 'Recepción (Staging)',
  SHOWROOM: 'Showroom (Exhibición)',
  DAMAGED: 'Mermas / Dañados',
};

// Mapeo de colores/clases para los almacenes
const WAREHOUSE_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  MAIN: { bg: 'rgba(56, 189, 248, 0.12)', text: '#38bdf8', border: 'rgba(56, 189, 248, 0.3)' }, // sky
  RECEPTION: { bg: 'rgba(34, 197, 94, 0.12)', text: '#22c55e', border: 'rgba(34, 197, 94, 0.3)' }, // green
  SHOWROOM: { bg: 'rgba(168, 85, 247, 0.12)', text: '#a855f7', border: 'rgba(168, 85, 247, 0.3)' }, // purple
  DAMAGED: { bg: 'rgba(239, 68, 68, 0.12)', text: '#ef4444', border: 'rgba(239, 68, 68, 0.3)' }, // red
};

// Función matemática precisa para calcular los días restantes
const calculateDaysRemaining = (expiryDateStr: string | null | undefined): number => {
  if (!expiryDateStr) return Infinity;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const expiry = new Date(expiryDateStr);
  expiry.setHours(0, 0, 0, 0);
  const diffTime = expiry.getTime() - today.getTime();
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
};

const ExpiryReportView: React.FC = () => {
  // Estados para datos
  const [lots, setLots] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  // Estados de ordenamiento y filtrado
  const [sortKey, setSortKey] = useState<string>('daysRemaining');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const [alertFilter, setAlertFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Carga de lotes desde el endpoint REST nativo de Payload CMS
  const fetchLotsData = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      // Consultamos de forma segura lotes con stock activo (quantity > 0)
      const url = `/api/inventory-lots?where[quantity][greater_than]=0&limit=1000&depth=1`;
      const res = await fetch(url);
      if (res.ok) {
        const json = await res.json();
        const docs = json.docs || [];
        
        // Mapear y pre-calcular campos críticos de ordenamiento (como días restantes)
        const processedDocs = docs.map((lot: any) => {
          const days = calculateDaysRemaining(lot.expiryDate);
          
          // Clasificación de estado de alerta
          let alertStatus = 'VALID';
          if (days < 0) {
            alertStatus = 'EXPIRED';
          } else if (days <= 30) {
            alertStatus = 'CRITICAL';
          } else if (days <= 60) {
            alertStatus = 'PREVENTIVE';
          }

          return {
            ...lot,
            daysRemaining: days,
            alertStatus,
            productTitle: lot.product?.title || 'Producto Sin Nombre',
            productSku: lot.product?.sku || 'S/N',
            productCode: lot.product?.code || 'S/C',
          };
        });

        setLots(processedDocs);
      } else {
        setErrorMsg('Error al consultar los lotes en el servidor.');
      }
    } catch (err) {
      console.error(err);
      setErrorMsg('No se pudo establecer conexión con el servidor para leer los lotes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLotsData();
  }, []);

  // KPIs de la cabecera
  const kpis = useMemo(() => {
    let totalActive = 0;
    let expiredCount = 0;
    let criticalCount = 0;
    let preventiveCount = 0;

    lots.forEach((lot) => {
      totalActive++;
      if (lot.daysRemaining < 0) {
        expiredCount++;
      } else if (lot.daysRemaining <= 30) {
        criticalCount++;
      } else if (lot.daysRemaining <= 60) {
        preventiveCount++;
      }
    });

    return { totalActive, expiredCount, criticalCount, preventiveCount };
  }, [lots]);

  // Manejo del ordenamiento
  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDirection('asc');
    }
  };

  // Filtrado reactivo en caliente (Client-side)
  const filteredAndSortedLots = useMemo(() => {
    // 1. Filtrado
    const filtered = lots.filter((lot) => {
      // Filtro de almacén
      if (warehouseFilter !== 'ALL' && lot.warehouse !== warehouseFilter) {
        return false;
      }

      // Filtro de estado de alerta
      if (alertFilter !== 'ALL' && lot.alertStatus !== alertFilter) {
        return false;
      }

      // Búsqueda libre
      if (searchQuery.trim() !== '') {
        const query = searchQuery.toLowerCase();
        const title = lot.productTitle.toLowerCase();
        const sku = lot.productSku.toLowerCase();
        const code = lot.productCode.toLowerCase();
        const lotNum = (lot.lotNumber || '').toLowerCase();
        const wh = (WAREHOUSE_LABELS[lot.warehouse] || lot.warehouse || '').toLowerCase();

        return (
          title.includes(query) ||
          sku.includes(query) ||
          code.includes(query) ||
          lotNum.includes(query) ||
          wh.includes(query)
        );
      }

      return true;
    });

    // 2. Ordenamiento
    filtered.sort((a, b) => {
      let valA = a[sortKey];
      let valB = b[sortKey];

      // Ordenar cadenas de texto sin importar mayúsculas
      if (typeof valA === 'string') {
        valA = valA.toLowerCase();
        valB = valB.toLowerCase();
      }

      if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });

    return filtered;
  }, [lots, sortKey, sortDirection, warehouseFilter, alertFilter, searchQuery]);

  // Exportar reporte a Excel (CSV)
  const handleExportCSV = () => {
    if (filteredAndSortedLots.length === 0) {
      alert('No hay registros filtrados para exportar.');
      return;
    }

    const headers = [
      'Producto',
      'SKU',
      'Código Interno',
      'Número de Lote',
      'Almacén',
      'Fecha de Vencimiento',
      'Días Restantes',
      'Estado Alerta',
      'Cantidad en Stock'
    ];

    const rows = filteredAndSortedLots.map((lot) => {
      let alertLabel = 'Vigente';
      if (lot.daysRemaining < 0) alertLabel = 'Vencido';
      else if (lot.daysRemaining <= 30) alertLabel = 'Crítico (<30d)';
      else if (lot.daysRemaining <= 60) alertLabel = 'Preventivo (<60d)';

      return [
        lot.productTitle.replace(/"/g, '""'),
        lot.productSku,
        lot.productCode,
        lot.lotNumber || 'S/N',
        WAREHOUSE_LABELS[lot.warehouse] || lot.warehouse,
        lot.expiryDate ? new Date(lot.expiryDate).toLocaleDateString('es-ES') : 'Sin fecha',
        lot.daysRemaining === Infinity ? 'Infinito' : lot.daysRemaining,
        alertLabel,
        lot.quantity || 0
      ];
    });

    // Usar ';' para compatibilidad perfecta en Excel en español
    const csvContent = [
      headers.map(h => `"${h}"`).join(';'),
      ...rows.map(row => row.map(val => `"${String(val).replace(/"/g, '""')}"`).join(';'))
    ].join('\n');

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `Reporte_Vencimientos_Lotes_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="expiry-container">
      <style dangerouslySetInnerHTML={{ __html: `
        .expiry-container { padding: 40px; font-family: 'Inter', system-ui, sans-serif; background: #0f172a; min-height: 100vh; color: #f8fafc; box-sizing: border-box; }
        .expiry-header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid #334155; padding-bottom: 25px; margin-bottom: 25px; }
        .expiry-title { margin: 0; font-size: 26px; font-weight: 800; color: #f8fafc; letter-spacing: -0.5px; }
        .expiry-subtitle { margin: 5px 0 0 0; color: #94a3b8; font-size: 13px; }
        
        /* KPIS GRID */
        .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 20px; margin-bottom: 25px; }
        .kpi-card { background: #1e293b; padding: 20px; border-radius: 12px; border-left: 4px solid #475569; border-top: 1px solid rgba(255,255,255,0.05); }
        .kpi-card-label { font-size: 11px; text-transform: uppercase; font-weight: bold; color: #94a3b8; letter-spacing: 0.05em; display: block; margin-bottom: 5px; }
        .kpi-card-value { font-size: 28px; font-weight: 800; color: #f8fafc; }
        
        /* FILTERS BAR */
        .filter-bar { background: #1e293b; padding: 18px 24px; border-radius: 12px; border: 1px solid #334155; display: flex; flex-wrap: wrap; gap: 20px; align-items: flex-end; margin-bottom: 25px; }
        .filter-group { display: flex; flex-direction: column; gap: 6px; }
        .filter-group label { font-size: 11px; font-weight: bold; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.03em; }
        .filter-group select, .filter-group input { background: #0f172a; color: #f8fafc; border: 1px solid #475569; padding: 10px 14px; border-radius: 8px; font-size: 13.5px; outline: none; transition: border-color 0.2s; }
        .filter-group select:focus, .filter-group input:focus { border-color: #38bdf8; }
        
        /* DATA TABLE */
        .table-card { background: #1e293b; border-radius: 12px; border: 1px solid #334155; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1); }
        .expiry-table { width: 100%; border-collapse: collapse; text-align: left; font-size: 13px; }
        .expiry-table th { background: #0f172a; padding: 16px 20px; font-weight: bold; color: #94a3b8; border-bottom: 2px solid #334155; cursor: pointer; transition: color 0.15s; user-select: none; }
        .expiry-table th:hover { color: #f8fafc; }
        .expiry-table td { padding: 14px 20px; color: #cbd5e1; border-bottom: 1px solid #334155; vertical-align: middle; }
        .expiry-table tr { transition: background 0.15s; }
        .expiry-table tbody tr:hover { background: rgba(255, 255, 255, 0.02); }
        
        /* BADGES */
        .alert-badge { display: inline-block; padding: 4px 10px; borderRadius: 9999px; fontSize: 11px; fontWeight: bold; text-align: center; }
        .location-badge { display: inline-block; padding: 3px 8px; border-radius: 6px; font-size: 11px; font-weight: bold; border: 1px solid transparent; }
        
        /* ACTION BUTTONS */
        .action-buttons { display: flex; gap: 12px; }
        .btn-excel { background: #10b981; color: white; border: none; padding: 12px 24px; border-radius: 8px; font-weight: bold; cursor: pointer; display: flex; align-items: center; gap: 8px; transition: background 0.2s; box-shadow: 0 4px 6px -1px rgba(16, 185, 129, 0.2); }
        .btn-excel:hover { background: #059669; }
        .btn-print { background: #334155; color: white; border: 1px solid #475569; padding: 12px 24px; border-radius: 8px; font-weight: bold; cursor: pointer; display: flex; align-items: center; gap: 8px; transition: all 0.2s; }
        .btn-print:hover { background: #475569; color: white; }
        
        /* SPINNER */
        .spinner { width: 36px; height: 36px; border: 3px solid rgba(56, 189, 248, 0.1); border-top-color: #38bdf8; border-radius: 50%; animation: spin 1s linear infinite; margin: 40px auto; }
        @keyframes spin { to { transform: rotate(360deg); } }
        
        @media print {
          .filter-bar, .action-buttons, .nav__wrap, .expiry-subtitle { display: none !important; }
          .expiry-container { padding: 0; background: white !important; color: black !important; }
          .expiry-title { margin-bottom: 30px; text-align: center; color: black !important; }
          .kpi-card { background: #f8f9fa !important; border: 1px solid #dee2e6 !important; color: black !important; }
          .kpi-card-value { color: black !important; }
          .table-card { border: 1px solid #dee2e6 !important; box-shadow: none; background: white !important; }
          .expiry-table th { background: #f1f3f5 !important; color: black !important; border-bottom: 2px solid #dee2e6 !important; }
          .expiry-table td { color: black !important; border-bottom: 1px solid #e9ecef !important; }
          .location-badge { border: 1px solid #dee2e6 !important; background: transparent !important; color: black !important; }
        }
      `}} />

      <div className="expiry-header">
        <div>
          <h1 className="expiry-title">📅 Control de Vencimiento de Lotes</h1>
          <p className="expiry-subtitle">ERP Interno • Rotación e Inteligencia de Inventario FEFO</p>
        </div>
        <div className="action-buttons">
          <button className="btn-excel" onClick={handleExportCSV}>
            📥 Exportar Reporte
          </button>
          <button className="btn-print" onClick={() => window.print()}>
            🖨️ Imprimir
          </button>
        </div>
      </div>

      {/* KPI SUMARIO DE LOTES */}
      <div className="kpi-grid">
        <div className="kpi-card" style={{ borderLeftColor: '#38bdf8' }}>
          <span className="kpi-card-label">Lotes Activos Totales</span>
          <div className="kpi-card-value">{loading ? '...' : kpis.totalActive}</div>
        </div>
        <div className="kpi-card" style={{ borderLeftColor: '#ef4444' }}>
          <span className="kpi-card-label">🚨 Lotes Vencidos</span>
          <div className="kpi-card-value" style={{ color: kpis.expiredCount > 0 ? '#ef4444' : '#f8fafc' }}>
            {loading ? '...' : kpis.expiredCount}
          </div>
        </div>
        <div className="kpi-card" style={{ borderLeftColor: '#f97316' }}>
          <span className="kpi-card-label">⚠️ Crítico (&lt;30 días)</span>
          <div className="kpi-card-value" style={{ color: kpis.criticalCount > 0 ? '#f97316' : '#f8fafc' }}>
            {loading ? '...' : kpis.criticalCount}
          </div>
        </div>
        <div className="kpi-card" style={{ borderLeftColor: '#eab308' }}>
          <span className="kpi-card-label">⚡ Preventivo (&lt;60 días)</span>
          <div className="kpi-card-value" style={{ color: kpis.preventiveCount > 0 ? '#eab308' : '#f8fafc' }}>
            {loading ? '...' : kpis.preventiveCount}
          </div>
        </div>
      </div>

      {/* FILTROS E INDEXACIÓN EN CALIENTE */}
      <div className="filter-bar">
        <div className="filter-group">
          <label>Almacén</label>
          <select value={warehouseFilter} onChange={(e) => setWarehouseFilter(e.target.value)}>
            <option value="ALL">📍 Todos los Almacenes</option>
            <option value="MAIN">Sala de Ventas (Disponible)</option>
            <option value="RECEPTION">Recepción (Staging)</option>
            <option value="SHOWROOM">Showroom (Exhibición)</option>
            <option value="DAMAGED">Mermas / Dañados</option>
          </select>
        </div>

        <div className="filter-group">
          <label>Nivel de Alerta</label>
          <select value={alertFilter} onChange={(e) => setAlertFilter(e.target.value)}>
            <option value="ALL">🔍 Todas las Alertas</option>
            <option value="EXPIRED">🚨 Solo Vencidos</option>
            <option value="CRITICAL">⚠️ Críticos (&lt;30 días)</option>
            <option value="PREVENTIVE">⚡ Preventivos (&lt;60 días)</option>
            <option value="VALID">🟢 Vigentes / Seguros</option>
          </select>
        </div>

        <div className="filter-group">
          <label>Búsqueda Rápida</label>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por producto, SKU, lote..."
            style={{ width: '280px' }}
          />
        </div>

        <div style={{ flex: 1 }}></div>
        <div style={{ color: '#94a3b8', fontSize: '13px', paddingBottom: '10px' }}>
          Mostrando <strong style={{ color: '#f8fafc' }}>{filteredAndSortedLots.length}</strong> lotes en stock
        </div>
      </div>

      {/* RESULTADOS EN TABLA DE ALTA DENSIDAD */}
      <div className="table-card">
        {loading ? (
          <div style={{ padding: '60px 0', textAlign: 'center' }}>
            <div className="spinner"></div>
            <p style={{ color: '#94a3b8', fontSize: '14px', margin: 0 }}>Cargando información del inventario FEFO...</p>
          </div>
        ) : errorMsg ? (
          <div style={{ padding: '40px', textAlign: 'center' }}>
            <span style={{ fontSize: '30px' }}>⚠️</span>
            <p style={{ color: '#ef4444', fontWeight: 'bold' }}>{errorMsg}</p>
            <button
              onClick={fetchLotsData}
              style={{ padding: '10px 20px', background: '#0284c7', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', marginTop: '15px' }}
            >
              Reintentar Consulta
            </button>
          </div>
        ) : filteredAndSortedLots.length === 0 ? (
          <div style={{ padding: '50px', textAlign: 'center' }}>
            <span style={{ fontSize: '32px' }}>🔍</span>
            <p style={{ color: '#94a3b8', fontSize: '15px', marginTop: '10px', marginBlockEnd: 0 }}>
              No se encontraron lotes activos que coincidan con los filtros seleccionados.
            </p>
          </div>
        ) : (
          <table className="expiry-table">
            <thead>
              <tr>
                <th onClick={() => handleSort('productTitle')}>
                  Producto {sortKey === 'productTitle' ? (sortDirection === 'asc' ? '▲' : '▼') : ''}
                </th>
                <th onClick={() => handleSort('productSku')} style={{ width: '120px' }}>
                  SKU {sortKey === 'productSku' ? (sortDirection === 'asc' ? '▲' : '▼') : ''}
                </th>
                <th onClick={() => handleSort('lotNumber')} style={{ width: '130px' }}>
                  Lote # {sortKey === 'lotNumber' ? (sortDirection === 'asc' ? '▲' : '▼') : ''}
                </th>
                <th onClick={() => handleSort('warehouse')} style={{ width: '180px' }}>
                  Almacén {sortKey === 'warehouse' ? (sortDirection === 'asc' ? '▲' : '▼') : ''}
                </th>
                <th onClick={() => handleSort('quantity')} style={{ width: '100px', textAlign: 'center' }}>
                  Existencia {sortKey === 'quantity' ? (sortDirection === 'asc' ? '▲' : '▼') : ''}
                </th>
                <th onClick={() => handleSort('expiryDate')} style={{ width: '160px' }}>
                  Vencimiento {sortKey === 'expiryDate' ? (sortDirection === 'asc' ? '▲' : '▼') : ''}
                </th>
                <th onClick={() => handleSort('daysRemaining')} style={{ width: '180px' }}>
                  Días Restantes {sortKey === 'daysRemaining' ? (sortDirection === 'asc' ? '▲' : '▼') : ''}
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredAndSortedLots.map((lot) => {
                const whColor = WAREHOUSE_COLORS[lot.warehouse] || { bg: '#475569', text: '#fff', border: 'transparent' };
                const isExpired = lot.daysRemaining < 0;
                
                // Configurar el Badge de Alerta
                let statusBg = 'rgba(34, 197, 94, 0.15)';
                let statusText = '#22c55e';
                let alertLabel = 'Vigente';

                if (isExpired) {
                  statusBg = 'rgba(239, 68, 68, 0.15)';
                  statusText = '#f87171';
                  alertLabel = '🚨 Vencido';
                } else if (lot.daysRemaining <= 30) {
                  statusBg = 'rgba(249, 115, 22, 0.15)';
                  statusText = '#fb923c';
                  alertLabel = '⚠️ Crítico';
                } else if (lot.daysRemaining <= 60) {
                  statusBg = 'rgba(234, 179, 8, 0.15)';
                  statusText = '#facc15';
                  alertLabel = '⚡ Preventivo';
                }

                return (
                  <tr key={lot.id}>
                    {/* Producto */}
                    <td style={{ fontWeight: 'bold', color: '#f8fafc' }}>
                      {lot.productTitle}
                    </td>
                    {/* SKU */}
                    <td style={{ color: '#94a3b8', fontFamily: 'monospace' }}>
                      {lot.productSku}
                    </td>
                    {/* Lote */}
                    <td style={{ fontWeight: '500' }}>
                      {lot.lotNumber || 'S/N'}
                    </td>
                    {/* Almacén */}
                    <td>
                      <span
                        className="location-badge"
                        style={{
                          backgroundColor: whColor.bg,
                          color: whColor.text,
                          borderColor: whColor.border,
                        }}
                      >
                        📍 {WAREHOUSE_LABELS[lot.warehouse] || lot.warehouse}
                      </span>
                    </td>
                    {/* Existencia */}
                    <td style={{ textAlign: 'center', fontWeight: 'bold' }}>
                      {lot.quantity}
                    </td>
                    {/* Vencimiento */}
                    <td style={{ fontWeight: '500' }}>
                      {lot.expiryDate ? new Date(lot.expiryDate).toLocaleDateString('es-ES') : 'Sin fecha'}
                    </td>
                    {/* Días Restantes / Badge */}
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span
                          className="alert-badge"
                          style={{
                            backgroundColor: statusBg,
                            color: statusText,
                          }}
                        >
                          {alertLabel}
                        </span>
                        <span style={{
                          fontWeight: 'bold',
                          color: isExpired ? '#ef4444' : (lot.daysRemaining <= 30 ? '#f97316' : (lot.daysRemaining <= 60 ? '#eab308' : '#94a3b8'))
                        }}>
                          {lot.daysRemaining === Infinity
                            ? 'N/A'
                            : (isExpired
                              ? `Hace ${Math.abs(lot.daysRemaining)} días`
                              : `Quedan ${lot.daysRemaining} días`
                            )
                          }
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

export default ExpiryReportView;
