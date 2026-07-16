import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useForm } from 'payload/components/forms';
import { useDocumentInfo } from 'payload/components/utilities';

// Human-readable Spanish labels mapping for database concept codes
const CONCEPT_LABELS: Record<string, string> = {
  order: '🛒 Orden de Venta',
  cancellation: '🔄 Cancelación / Reversión',
  purchase: '📦 Compra a Proveedor',
  reception: '📥 Recepción de Mercancía',
  transfer: '↔️ Transferencia entre Almacenes',
  shrinkage: '⚠️ Merma / Daño',
  internal_consumption: '🧼 Consumo Interno',
  manual_adjustment: '🛠️ Ajuste Manual',
  increase_adjustment: '📈 Cargo al Inventario (+)',
  decrease_adjustment: '📉 Descargo de Inventario (-)',
  initial_balance: '⚓ Balance Inicial',
  transformation_in: '✂️ Entrada por Transformación',
  transformation_out: '✂️ Salida por Transformación',
};

// Mapeo de colores/clases para los badges de concepto
const CONCEPT_COLORS: Record<string, { bg: string; text: string }> = {
  order: { bg: 'rgba(56, 189, 248, 0.15)', text: '#38bdf8' }, // sky blue
  cancellation: { bg: 'rgba(251, 146, 60, 0.15)', text: '#fb923c' }, // orange
  purchase: { bg: 'rgba(16, 185, 129, 0.15)', text: '#10b981' }, // emerald
  reception: { bg: 'rgba(34, 197, 94, 0.15)', text: '#22c55e' }, // green
  transfer: { bg: 'rgba(168, 85, 247, 0.15)', text: '#a855f7' }, // purple
  shrinkage: { bg: 'rgba(239, 68, 68, 0.15)', text: '#ef4444' }, // red
  internal_consumption: { bg: 'rgba(244, 63, 94, 0.15)', text: '#f43f5e' }, // rose
  manual_adjustment: { bg: 'rgba(234, 179, 8, 0.15)', text: '#eab308' }, // yellow
  increase_adjustment: { bg: 'rgba(16, 185, 129, 0.15)', text: '#10b981' }, // emerald
  decrease_adjustment: { bg: 'rgba(239, 68, 68, 0.15)', text: '#ef4444' }, // red
  initial_balance: { bg: 'rgba(100, 116, 139, 0.15)', text: '#94a3b8' }, // slate
  transformation_in: { bg: 'rgba(20, 184, 166, 0.15)', text: '#14b8a6' }, // teal
  transformation_out: { bg: 'rgba(244, 63, 94, 0.15)', text: '#f43f5e' }, // rose
};

// Human-readable Spanish labels mapping for database warehouses
const WAREHOUSE_LABELS: Record<string, string> = {
  MAIN: 'Sala de Ventas',
  RECEPTION: 'Recepción (Staging)',
  SHOWROOM: 'Showroom (Exhibición)',
  DAMAGED: 'Mermas / Dañados',
};

const KardexAuditor: React.FC<any> = () => {
  const { id } = useDocumentInfo();
  const { fields = {} } = (useForm() || {}) as any;

  // Obtener datos del producto actual
  const productId = id;
  const productTitle = fields.title?.value || 'Producto';
  const sku = fields.sku?.value || '';
  const code = fields.code?.value || '';

  // Stocks actuales del producto (vía formulario/inicial)
  const stockMain = fields.stockMain?.value ?? 0;
  const stockReception = fields.stockReception?.value ?? 0;
  const stockShowroom = fields.stockShowroom?.value ?? 0;
  const stockDamaged = fields.stockDamaged?.value ?? 0;
  const totalStock = fields.quantity?.value ?? 0;

  // Estados
  const [isOpen, setIsOpen] = useState(false);
  const [movements, setMovements] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Estados de Filtros
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const [conceptFilter, setConceptFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Carga de movimientos desde el endpoint nativo de Payload CMS
  const fetchMovements = useCallback(async () => {
    if (!productId) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const url = `/api/inventory-movements?where[product][equals]=${productId}&limit=1000&sort=-sequenceNumber`;
      const res = await fetch(url);
      if (res.ok) {
        const json = await res.json();
        setMovements(json.docs || []);
      } else {
        setErrorMsg('Error al consultar los movimientos en el servidor.');
      }
    } catch (err) {
      console.error(err);
      setErrorMsg('No se pudo establecer conexión para consultar el Kardex.');
    } finally {
      setLoading(false);
    }
  }, [productId]);

  // Disparar carga cuando se abre el modal
  useEffect(() => {
    if (isOpen) {
      fetchMovements();
    }
  }, [isOpen, fetchMovements]);

  // Formateador robusto del usuario responsable
  const formatUser = (userVal: any) => {
    if (!userVal) return '-';
    if (typeof userVal === 'string') return userVal;
    if (typeof userVal === 'object') {
      const name = userVal.name || userVal.username || [userVal.firstName, userVal.lastName].filter(Boolean).join(' ') || userVal.email || userVal.id;
      return name;
    }
    return '-';
  };

  // Filtrado reactivo del lado del cliente
  const filteredMovements = useMemo(() => {
    return movements.filter(mov => {
      // 1. Filtro de almacén
      if (warehouseFilter !== 'ALL' && mov.warehouse !== warehouseFilter) {
        return false;
      }

      // 2. Filtro de concepto
      if (conceptFilter !== 'ALL') {
        // Agrupar los conceptos de ajuste manual para facilidad de lectura
        if (conceptFilter === 'AJUSTES') {
          if (!['manual_adjustment', 'increase_adjustment', 'decrease_adjustment'].includes(mov.concept)) {
            return false;
          }
        } else if (conceptFilter === 'TRANSFORMACIONES') {
          if (!['transformation_in', 'transformation_out'].includes(mov.concept)) {
            return false;
          }
        } else if (mov.concept !== conceptFilter) {
          return false;
        }
      }

      // 3. Barra de búsqueda libre
      if (searchQuery.trim() !== '') {
        const query = searchQuery.toLowerCase();
        const seq = String(mov.sequenceNumber || '');
        const conceptLabel = (CONCEPT_LABELS[mov.concept] || mov.concept || '').toLowerCase();
        const whLabel = (WAREHOUSE_LABELS[mov.warehouse] || mov.warehouse || '').toLowerCase();
        const userLabel = formatUser(mov.user).toLowerCase();
        const refDoc = (mov.referenceDocument || '').toLowerCase();
        const notes = (mov.notes || '').toLowerCase();
        const qty = String(mov.quantity || '');

        return (
          seq.includes(query) ||
          conceptLabel.includes(query) ||
          whLabel.includes(query) ||
          userLabel.includes(query) ||
          refDoc.includes(query) ||
          notes.includes(query) ||
          qty.includes(query)
        );
      }

      return true;
    });
  }, [movements, warehouseFilter, conceptFilter, searchQuery]);

  // Exportar a Excel (CSV) con UTF-8 BOM
  const handleExportCSV = () => {
    if (filteredMovements.length === 0) {
      alert('No hay movimientos filtrados para exportar.');
      return;
    }

    const headers = [
      'Secuencia',
      'Fecha / Hora',
      'Concepto',
      'Almacén',
      'Tipo de Movimiento',
      'Cantidad Movida',
      'Stock Anterior (Global)',
      'Stock Nuevo (Global)',
      'Referencia / Documento',
      'Responsable',
      'Justificación / Notas'
    ];

    const rows = filteredMovements.map(mov => [
      mov.sequenceNumber || '',
      new Date(mov.createdAt).toLocaleString('es-ES'),
      (CONCEPT_LABELS[mov.concept] || mov.concept || '').replace(/[^\w\s\(\)\+\-\/]/g, '').trim(),
      WAREHOUSE_LABELS[mov.warehouse] || mov.warehouse || '',
      mov.type === 'in' ? 'Entrada (+)' : 'Salida (-)',
      mov.quantity || 0,
      mov.previousStock || 0,
      mov.newStock || 0,
      mov.referenceDocument || '',
      formatUser(mov.user),
      (mov.notes || '').replace(/[\n\r]+/g, ' ')
    ]);

    // Usar ';' como delimitador es óptimo para Excel en español
    const csvContent = [
      headers.map(h => `"${h}"`).join(';'),
      ...rows.map(row => row.map(val => `"${String(val).replace(/"/g, '""')}"`).join(';'))
    ].join('\n');

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeTitle = productTitle.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
    link.setAttribute('href', url);
    link.setAttribute('download', `Kardex_${safeTitle}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Botón deshabilitado si no se ha guardado el producto
  if (!productId) {
    return (
      <div style={{ marginBottom: '25px', padding: '12px', background: 'rgba(239, 68, 68, 0.08)', borderRadius: '8px', border: '1px dashed rgba(239, 68, 68, 0.3)' }}>
        <button
          type="button"
          disabled
          style={{
            width: '100%',
            padding: '12px',
            background: '#475569',
            color: '#94a3b8',
            border: 'none',
            borderRadius: '6px',
            fontWeight: 'bold',
            cursor: 'not-allowed',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            fontSize: '13px',
          }}
        >
          <span>📊 Auditoría de Movimientos</span>
        </button>
        <p style={{ fontSize: '11px', color: '#ef4444', marginTop: '6px', textAlign: 'center', marginBlockEnd: 0 }}>
          ⚠️ Guarde el producto primero para habilitar la auditoría de Kardex.
        </p>
      </div>
    );
  }

  return (
    <div style={{ marginBottom: '25px' }}>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        style={{
          width: '100%',
          padding: '12px',
          background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
          color: '#fff',
          border: 'none',
          borderRadius: '6px',
          fontWeight: 'bold',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px',
          fontSize: '13px',
          boxShadow: '0 4px 6px -1px rgba(2, 132, 199, 0.3), 0 2px 4px -1px rgba(2, 132, 199, 0.2)',
          transition: 'all 0.2s ease-in-out',
        }}
        onMouseOver={(e) => {
          e.currentTarget.style.transform = 'translateY(-1px)';
          e.currentTarget.style.boxShadow = '0 6px 12px -2px rgba(2, 132, 199, 0.4), 0 3px 6px -2px rgba(2, 132, 199, 0.3)';
        }}
        onMouseOut={(e) => {
          e.currentTarget.style.transform = 'translateY(0)';
          e.currentTarget.style.boxShadow = '0 4px 6px -1px rgba(2, 132, 199, 0.3), 0 2px 4px -1px rgba(2, 132, 199, 0.2)';
        }}
      >
        <span>📊 Auditoría de Movimientos</span>
      </button>

      {/* Modal Overlay Glassmorphic */}
      {isOpen && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            background: 'rgba(15, 23, 42, 0.75)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99999,
            padding: '20px',
            boxSizing: 'border-box',
            fontFamily: 'system-ui, -apple-system, sans-serif',
          }}
          onClick={() => setIsOpen(false)}
        >
          {/* Modal Container Sleek Slate Theme */}
          <div
            style={{
              background: '#0f172a',
              color: '#f8fafc',
              padding: '30px',
              borderRadius: '16px',
              width: '100%',
              maxWidth: '1280px',
              height: '90vh',
              maxHeight: '900px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.08)',
              display: 'flex',
              flexDirection: 'column',
              boxSizing: 'border-box',
              animation: 'modalReveal 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px solid #334155', paddingBottom: '20px', marginBottom: '20px' }}>
              <div>
                <h2 style={{ margin: 0, color: '#f8fafc', fontSize: '22px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span>📊 Auditoría de Kardex de Inventario</span>
                </h2>
                <p style={{ margin: '5px 0 0 0', color: '#94a3b8', fontSize: '13px' }}>
                  Bitácora de movimientos completa para: <strong style={{ color: '#38bdf8' }}>{productTitle}</strong> 
                  {sku && ` (SKU: ${sku})`} {code && ` (Código: ${code})`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                style={{
                  background: '#1e293b',
                  color: '#94a3b8',
                  border: '1px solid #334155',
                  padding: '8px 16px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontWeight: 'bold',
                  fontSize: '12px',
                  transition: 'all 0.2s',
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.background = '#334155';
                  e.currentTarget.style.color = '#fff';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.background = '#1e293b';
                  e.currentTarget.style.color = '#94a3b8';
                }}
              >
                Cerrar ✕
              </button>
            </div>

            {/* LIVE STOCKS SUMMARY ROW */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '15px', marginBottom: '20px' }}>
              <div style={{ background: '#1e293b', padding: '12px', borderRadius: '8px', borderLeft: '3px solid #38bdf8' }}>
                <span style={{ fontSize: '11px', color: '#94a3b8', display: 'block', textTransform: 'uppercase', fontWeight: 'bold' }}>Sala de Ventas</span>
                <strong style={{ fontSize: '18px', color: '#f8fafc' }}>{stockMain}</strong>
              </div>
              <div style={{ background: '#1e293b', padding: '12px', borderRadius: '8px', borderLeft: '3px solid #22c55e' }}>
                <span style={{ fontSize: '11px', color: '#94a3b8', display: 'block', textTransform: 'uppercase', fontWeight: 'bold' }}>Recepción</span>
                <strong style={{ fontSize: '18px', color: '#f8fafc' }}>{stockReception}</strong>
              </div>
              <div style={{ background: '#1e293b', padding: '12px', borderRadius: '8px', borderLeft: '3px solid #a855f7' }}>
                <span style={{ fontSize: '11px', color: '#94a3b8', display: 'block', textTransform: 'uppercase', fontWeight: 'bold' }}>Showroom</span>
                <strong style={{ fontSize: '18px', color: '#f8fafc' }}>{stockShowroom}</strong>
              </div>
              <div style={{ background: '#1e293b', padding: '12px', borderRadius: '8px', borderLeft: '3px solid #ef4444' }}>
                <span style={{ fontSize: '11px', color: '#94a3b8', display: 'block', textTransform: 'uppercase', fontWeight: 'bold' }}>Mermas</span>
                <strong style={{ fontSize: '18px', color: '#f8fafc' }}>{stockDamaged}</strong>
              </div>
              <div style={{ background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)', padding: '12px', borderRadius: '8px', border: '1px solid #334155', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                <span style={{ fontSize: '11px', color: '#38bdf8', display: 'block', textTransform: 'uppercase', fontWeight: 'bold' }}>TOTAL GLOBAL</span>
                <strong style={{ fontSize: '20px', color: '#0ea5e9' }}>{totalStock}</strong>
              </div>
            </div>

            {/* FILTERS TOOLBAR */}
            <div style={{
              background: '#1e293b',
              padding: '15px 20px',
              borderRadius: '10px',
              marginBottom: '20px',
              display: 'flex',
              flexWrap: 'wrap',
              gap: '15px',
              alignItems: 'center',
              justifyContent: 'space-between',
              border: '1px solid #334155'
            }}>
              <div style={{ display: 'flex', gap: '15px', flexWrap: 'wrap', alignItems: 'center' }}>
                {/* Warehouse Filter */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label style={{ fontSize: '11px', fontWeight: 'bold', color: '#94a3b8' }}>Almacén</label>
                  <select
                    value={warehouseFilter}
                    onChange={(e) => setWarehouseFilter(e.target.value)}
                    style={{
                      background: '#0f172a',
                      color: '#f8fafc',
                      border: '1px solid #475569',
                      padding: '8px 12px',
                      borderRadius: '6px',
                      fontSize: '13px',
                      cursor: 'pointer',
                      outline: 'none',
                    }}
                  >
                    <option value="ALL">📍 Todos los Almacenes</option>
                    <option value="MAIN">Sala de Ventas</option>
                    <option value="RECEPTION">Recepción (Staging)</option>
                    <option value="SHOWROOM">Showroom (Exhibición)</option>
                    <option value="DAMAGED">Mermas / Dañados</option>
                  </select>
                </div>

                {/* Concept Filter */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label style={{ fontSize: '11px', fontWeight: 'bold', color: '#94a3b8' }}>Concepto</label>
                  <select
                    value={conceptFilter}
                    onChange={(e) => setConceptFilter(e.target.value)}
                    style={{
                      background: '#0f172a',
                      color: '#f8fafc',
                      border: '1px solid #475569',
                      padding: '8px 12px',
                      borderRadius: '6px',
                      fontSize: '13px',
                      cursor: 'pointer',
                      outline: 'none',
                    }}
                  >
                    <option value="ALL">🔍 Todos los Conceptos</option>
                    <option value="order">Venta (Orden)</option>
                    <option value="purchase">Compra a Proveedor</option>
                    <option value="reception">Recepción de Mercancía</option>
                    <option value="transfer">Transferencia Interna</option>
                    <option value="AJUSTES">Ajustes Manuales (Todos)</option>
                    <option value="shrinkage">Mermas</option>
                    <option value="internal_consumption">Consumo Interno</option>
                    <option value="TRANSFORMACIONES">Transformaciones Detal</option>
                    <option value="initial_balance">Balance Inicial</option>
                    <option value="cancellation">Cancelaciones / Reversiones</option>
                  </select>
                </div>

                {/* Search Text */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label style={{ fontSize: '11px', fontWeight: 'bold', color: '#94a3b8' }}>Búsqueda Libre</label>
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar por notas, referencia, responsable, secuencia..."
                    style={{
                      background: '#0f172a',
                      color: '#f8fafc',
                      border: '1px solid #475569',
                      padding: '8px 12px',
                      borderRadius: '6px',
                      fontSize: '13px',
                      width: '320px',
                      outline: 'none',
                    }}
                  />
                </div>
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  style={{
                    background: '#10b981',
                    color: '#fff',
                    border: 'none',
                    padding: '10px 18px',
                    borderRadius: '6px',
                    fontWeight: 'bold',
                    fontSize: '13px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    boxShadow: '0 4px 6px -1px rgba(16, 185, 129, 0.2)',
                    transition: 'background 0.2s',
                  }}
                  onMouseOver={(e) => e.currentTarget.style.background = '#059669'}
                  onMouseOut={(e) => e.currentTarget.style.background = '#10b981'}
                >
                  <span>📥 Exportar a Excel</span>
                </button>
                <button
                  type="button"
                  onClick={fetchMovements}
                  disabled={loading}
                  style={{
                    background: '#334155',
                    color: '#f8fafc',
                    border: 'none',
                    padding: '10px 14px',
                    borderRadius: '6px',
                    fontWeight: 'bold',
                    fontSize: '13px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {loading ? '⏳' : '🔄'}
                </button>
              </div>
            </div>

            {/* RESULTS TABLE BOX */}
            <div style={{ flex: 1, overflowY: 'auto', border: '1px solid #334155', borderRadius: '10px', background: '#1e293b' }}>
              {loading ? (
                <div style={{ display: 'flex', height: '100%', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '15px' }}>
                  <div className="spinner" />
                  <p style={{ color: '#94a3b8', fontSize: '14px', margin: 0 }}>Cargando bitácora de movimientos...</p>
                </div>
              ) : errorMsg ? (
                <div style={{ display: 'flex', height: '100%', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px', textAlign: 'center' }}>
                  <span style={{ fontSize: '36px' }}>⚠️</span>
                  <p style={{ color: '#ef4444', fontWeight: 'bold', fontSize: '15px', marginTop: '10px' }}>{errorMsg}</p>
                  <button type="button" onClick={fetchMovements} style={{ background: '#0284c7', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: '6px', marginTop: '15px', cursor: 'pointer' }}>Reintentar</button>
                </div>
              ) : filteredMovements.length === 0 ? (
                <div style={{ display: 'flex', height: '100%', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px', textAlign: 'center' }}>
                  <span style={{ fontSize: '36px' }}>🔍</span>
                  <p style={{ color: '#94a3b8', fontSize: '15px', marginTop: '10px', marginBlockEnd: 0 }}>No se encontraron registros de movimientos con los filtros aplicados.</p>
                  {movements.length === 0 && <p style={{ color: '#64748b', fontSize: '12px', marginTop: '5px' }}>Este producto aún no registra transacciones en el Kardex.</p>}
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ background: '#0f172a', borderBottom: '2px solid #334155', position: 'sticky', top: 0, zIndex: 10 }}>
                      <th style={{ padding: '12px 16px', color: '#94a3b8', width: '70px', fontWeight: 'bold' }}>Sec.</th>
                      <th style={{ padding: '12px 16px', color: '#94a3b8', width: '150px', fontWeight: 'bold' }}>Fecha / Hora</th>
                      <th style={{ padding: '12px 16px', color: '#94a3b8', width: '220px', fontWeight: 'bold' }}>Concepto</th>
                      <th style={{ padding: '12px 16px', color: '#94a3b8', width: '160px', fontWeight: 'bold' }}>Almacén</th>
                      <th style={{ padding: '12px 16px', color: '#94a3b8', width: '100px', fontWeight: 'bold', textAlign: 'center' }}>Movimiento</th>
                      <th style={{ padding: '12px 16px', color: '#94a3b8', width: '180px', fontWeight: 'bold', textAlign: 'center' }}>Stock Global</th>
                      <th style={{ padding: '12px 16px', color: '#94a3b8', width: '150px', fontWeight: 'bold' }}>Referencia</th>
                      <th style={{ padding: '12px 16px', color: '#94a3b8', width: '120px', fontWeight: 'bold' }}>Responsable</th>
                      <th style={{ padding: '12px 16px', color: '#94a3b8', fontWeight: 'bold' }}>Notas / Justificación</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMovements.map((mov) => {
                      const isEntry = mov.type === 'in';
                      const badge = CONCEPT_COLORS[mov.concept] || { bg: 'rgba(71, 85, 105, 0.15)', text: '#94a3b8' };
                      
                      return (
                        <tr
                          key={mov.id}
                          style={{
                            borderBottom: '1px solid #334155',
                            borderLeft: isEntry ? '4px solid #10b981' : '4px solid #ef4444',
                            background: 'transparent',
                            transition: 'background 0.15s',
                          }}
                          onMouseOver={(e) => {
                            e.currentTarget.style.background = isEntry ? 'rgba(16, 185, 129, 0.04)' : 'rgba(239, 68, 68, 0.04)';
                          }}
                          onMouseOut={(e) => {
                            e.currentTarget.style.background = 'transparent';
                          }}
                        >
                          {/* Secuencia */}
                          <td style={{ padding: '12px 16px', fontWeight: 'bold', color: '#64748b' }}>
                            #{mov.sequenceNumber || '-'}
                          </td>
                          {/* Fecha */}
                          <td style={{ padding: '12px 16px', color: '#cbd5e1' }}>
                            {new Date(mov.createdAt).toLocaleString('es-ES', {
                              day: '2-digit',
                              month: '2-digit',
                              year: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })}
                          </td>
                          {/* Concepto */}
                          <td style={{ padding: '12px 16px' }}>
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '4px 10px',
                                borderRadius: '9999px',
                                fontSize: '11px',
                                fontWeight: 'bold',
                                backgroundColor: badge.bg,
                                color: badge.text,
                              }}
                            >
                              {CONCEPT_LABELS[mov.concept] || mov.concept || 'Otro'}
                            </span>
                          </td>
                          {/* Almacén */}
                          <td style={{ padding: '12px 16px', color: '#cbd5e1', fontWeight: '500' }}>
                            📍 {WAREHOUSE_LABELS[mov.warehouse] || mov.warehouse}
                          </td>
                          {/* Cantidad Movida */}
                          <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                            <span
                              style={{
                                color: isEntry ? '#10b981' : '#f87171',
                                fontWeight: '900',
                                fontSize: '14px',
                                display: 'inline-block',
                                padding: '2px 8px',
                                borderRadius: '4px',
                                background: isEntry ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                              }}
                            >
                              {isEntry ? `+${mov.quantity}` : mov.quantity}
                            </span>
                          </td>
                          {/* Stock Anterior vs Nuevo */}
                          <td style={{ padding: '12px 16px', color: '#94a3b8', textAlign: 'center' }}>
                            <span style={{ fontSize: '12px' }}>{mov.previousStock}</span>
                            <span style={{ margin: '0 8px', color: '#64748b' }}>→</span>
                            <strong style={{ color: '#38bdf8', fontSize: '13px' }}>{mov.newStock}</strong>
                          </td>
                          {/* Referencia Documento */}
                          <td style={{ padding: '12px 16px', color: '#cbd5e1', fontStyle: mov.referenceDocument ? 'normal' : 'italic' }}>
                            {mov.referenceDocument || '-'}
                          </td>
                          {/* Responsable */}
                          <td style={{ padding: '12px 16px', color: '#cbd5e1' }}>
                            👤 {formatUser(mov.user)}
                          </td>
                          {/* Notas */}
                          <td style={{ padding: '12px 16px', color: '#94a3b8', maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={mov.notes || ''}>
                            {mov.notes || '-'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {/* Modal Footer Statistics */}
            {!loading && !errorMsg && filteredMovements.length > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '20px', borderTop: '1px solid #334155', paddingTop: '15px', fontSize: '12px', color: '#64748b' }}>
                <div>
                  Mostrando <strong style={{ color: '#cbd5e1' }}>{filteredMovements.length}</strong> de <strong style={{ color: '#cbd5e1' }}>{movements.length}</strong> movimientos en historial.
                </div>
                <div style={{ display: 'flex', gap: '15px' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><span style={{ display: 'inline-block', width: '10px', height: '10px', background: '#10b981', borderRadius: '50%' }} /> Entradas</span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><span style={{ display: 'inline-block', width: '10px', height: '10px', background: '#ef4444', borderRadius: '50%' }} /> Salidas</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Embedded CSS for custom keyframe animations and animations */}
      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes modalReveal {
          from {
            opacity: 0;
            transform: scale(0.97) translateY(10px);
          }
          to {
            opacity: 1;
            transform: scale(1) translateY(0);
          }
        }
        .spinner {
          width: 32px;
          height: 32px;
          border: 3px solid rgba(56, 189, 248, 0.1);
          border-top-color: #38bdf8;
          border-radius: 50%;
          animation: spin 1s linear infinite;
        }
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
      `}} />
    </div>
  );
};

export default KardexAuditor;
