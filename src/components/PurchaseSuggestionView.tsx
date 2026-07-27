import React, { useState, useEffect } from 'react';
import { useConfig } from 'payload/components/utilities';
import { toast } from 'react-toastify';
import './PurchaseSuggestion.css'; 

const PurchaseSuggestionView: React.FC = () => {
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  
  const [loading, setLoading] = useState(false);
  const [creatingPO, setCreatingPO] = useState(false);
  const [hasCalculated, setHasCalculated] = useState(false);
  const [stats, setStats] = useState<any>(null);
  
  // Filtros
  const [selectedSupplier, setSelectedSupplier] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [days, setDays] = useState(30);
  const [leadTime, setLeadTime] = useState(7);
  const [showAll, setShowAll] = useState(false);

  const fetchFilters = async () => {
    try {
      const [suppliersRes, catsRes] = await Promise.all([
        fetch('/api/proveedores?limit=1000').then(r => r.json()),
        fetch('/api/categorias?limit=1000').then(r => r.json()),
      ]);
      
      // Ordenar proveedores alfabéticamente por nombre
      const sortedSuppliers = (suppliersRes.docs || []).sort((a: any, b: any) => 
        (a.name || '').localeCompare(b.name || '')
      );
      
      setSuppliers(sortedSuppliers);
      setCategories(catsRes.docs || []);
    } catch (err) {
      console.error('Error cargando filtros:', err);
    }
  };

  const fetchSuggestions = async () => {
    setLoading(true);
    try {
      let url = `/api/purchases/suggestion?days=${days}&leadTime=${leadTime}&showAll=${showAll}`;
      if (selectedSupplier) url += `&supplier=${selectedSupplier}`;
      if (selectedCategory) url += `&category=${selectedCategory}`;
      
      const res = await fetch(url);
      const data = await res.json();
      
      if (data.success) {
        setSuggestions(data.suggestions);
        setStats({
          totalInvestment: data.totalInvestment,
          totalItemsNeeded: data.totalItemsNeeded,
          highUrgencyItems: data.highUrgencyItems,
          totalItemsAnalyzed: data.totalItemsAnalyzed,
          usingHistoricalData: data.usingHistoricalData
        });
        setHasCalculated(true);
      } else {
        toast.error('Error: ' + data.error);
      }
    } catch (err) {
      toast.error('Error consultando el servidor.');
    } finally {
      setLoading(false);
    }
  };

  const handleGeneratePO = async () => {
    if (!selectedSupplier) {
      toast.warn('Debes filtrar por un Proveedor específico para generar una O.C.');
      return;
    }

    const itemsToBuy = suggestions.filter(s => Number(s.suggested) > 0);
    if (itemsToBuy.length === 0) {
      toast.warn('No hay ítems con cantidad mayor a 0 para comprar.');
      return;
    }

    if (!confirm(`¿Deseas generar una Orden de Compra para ${itemsToBuy.length} productos del proveedor seleccionado?`)) return;

    setCreatingPO(true);
    try {
      const res = await fetch('/api/purchases/bulk-po', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          supplierId: selectedSupplier,
          items: itemsToBuy.map(it => ({ id: it.id, suggested: it.suggested, cost: it.cost })),
        })
      });

      const data = await res.json();
      if (data.success) {
        toast.success(`Orden de Compra ${data.po.poNumber} generada exitosamente.`);
        fetchSuggestions();
      } else {
        toast.error('Error: ' + data.error);
      }
    } catch (err) {
      toast.error('Error enviando la solicitud.');
    } finally {
      setCreatingPO(false);
    }
  };
  const handleSuggestionChange = (productId: string, newValue: string) => {
    setSuggestions(prev => prev.map(s => {
      if (s.id === productId) {
        const val = newValue === '' ? 0 : Number(newValue);
        return { ...s, suggested: val };
      }
      return s;
    }));
  };

  useEffect(() => {
    fetchFilters();
  }, []);

  // Ordenamiento
  const [sortConfig, setSortConfig] = useState<{ key: string, direction: 'asc' | 'desc' } | null>({
    key: 'suggested',
    direction: 'desc'
  });

  const requestSort = (key: string) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const getSupplierName = (idOrIds: any) => {
    if (!idOrIds || (Array.isArray(idOrIds) && idOrIds.length === 0)) return '🔴 Sin proveedor';
    
    // Si es un array de IDs o de objetos poblados
    const ids = Array.isArray(idOrIds) ? idOrIds : [idOrIds];
    
    const names = ids.map(item => {
      const id = typeof item === 'object' ? item.id : item;
      const supplier = suppliers.find(s => s.id === id);
      return supplier ? supplier.name : '...';
    });

    return names.filter(n => n !== '...').join(', ') || 'Cargando...';
  };

  const sortedSuggestions = React.useMemo(() => {
    if (!sortConfig) return suggestions;

    return [...suggestions].sort((a, b) => {
      let aValue: any = a[sortConfig.key];
      let bValue: any = b[sortConfig.key];

      // Ordenar por Nombre Real del Proveedor
      if (sortConfig.key === 'supplier') {
        aValue = getSupplierName(a.supplier);
        bValue = getSupplierName(b.supplier);
      }

      // Prioridad para Urgencia
      if (sortConfig.key === 'urgency') {
        const priority: any = { high: 3, medium: 2, low: 1 };
        aValue = priority[a.urgency] || 0;
        bValue = priority[b.urgency] || 0;
      }

      if (sortConfig.key === 'totalStock') {
        aValue = a.totalStock ?? ((a.stockMain || 0) + (a.stockReception || 0) + (a.stockShowroom || 0));
        bValue = b.totalStock ?? ((b.stockMain || 0) + (b.stockReception || 0) + (b.stockShowroom || 0));
      }

      if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
  }, [suggestions, sortConfig, suppliers]);

  const getSortIcon = (key: string) => {
    if (sortConfig?.key !== key) return '↕️';
    return sortConfig.direction === 'asc' ? '🔼' : '🔽';
  };

  return (
    <div className="suggestion-container">
      <div className="suggestion-gutter">
        <div className="suggestion-header">
          <h1>
            💡 Sugerido de Compra Inteligente
            {stats?.usingHistoricalData && (
              <span className="historical-badge-info">📅 Histórico SQL 2025-26 ACTIVO</span>
            )}
          </h1>
          <p className="subtitle">Análisis global basado en velocidad de ventas (actual + hist) y niveles de stock (Sala, Recepción y Showroom).</p>
        </div>

        {stats && hasCalculated && (
          <div className="stats-summary">
            <div className="stat-card">
              <span className="stat-label">💰 Inversión Estimada</span>
              <span className="stat-value">
                ${suggestions
                  .filter(s => s.suggested > 0)
                  .reduce((acc, s) => acc + (s.suggested * (s.cost || 0)), 0)
                  .toLocaleString()}
              </span>
            </div>
            <div className="stat-card">
              <span className="stat-label">📦 Items a Comprar</span>
              <span className="stat-value">{suggestions.filter(s => s.suggested > 0).length}</span>
            </div>
            <div className="stat-card urgent">
              <span className="stat-label">🚨 Urgencias Críticas</span>
              <span className="stat-value">{suggestions.filter(s => s.urgency === 'high' && s.suggested > 0).length}</span>
            </div>
            <div className="stat-card info">
              <span className="stat-label">🔍 Items Analizados</span>
              <span className="stat-value">{stats.totalItemsAnalyzed}</span>
            </div>
          </div>
        )}

        <div className="filters-card">
          <div className="filter-group">
            <label>Proveedor</label>
            <select 
              value={selectedSupplier} 
              onChange={(e) => setSelectedSupplier(e.target.value)}
            >
              <option value="">-- Todos los Proveedores --</option>
              {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>

          <div className="filter-group">
            <label>Categoría</label>
            <select 
              value={selectedCategory} 
              onChange={(e) => setSelectedCategory(e.target.value)}
            >
              <option value="">-- Todas las Categorías --</option>
              {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          
          <div className="filter-group">
            <label>Días de Análisis</label>
            <input 
              type="number" 
              value={days} 
              onChange={(e) => setDays(Number(e.target.value))}
            />
          </div>

          <div className="filter-group">
            <label>Días de Reposición (Lead Time)</label>
            <input 
              type="number" 
              value={leadTime} 
              onChange={(e) => setLeadTime(Number(e.target.value))}
            />
          </div>

          <div className="filter-group-checkbox">
             <input 
               type="checkbox" 
               checked={showAll} 
               onChange={(e) => setShowAll(e.target.checked)} 
             />
             <label>Ver todos (con sugerido 0)</label>
          </div>

          <button className="btn-refresh" onClick={fetchSuggestions} disabled={loading}>
            {loading ? 'Calculando...' : hasCalculated ? '🔍 Recalcular Sugerido' : '🔍 Calcular Sugerido'}
          </button>
        </div>

        {hasCalculated && (
          <div className="actions-bar">
             <button 
               className="btn-po" 
               onClick={handleGeneratePO} 
               disabled={creatingPO || !selectedSupplier || suggestions.length === 0}
             >
               {creatingPO ? 'Generando...' : '📝 Generar Orden de Compra'}
             </button>
          </div>
        )}

        {!hasCalculated ? (
          <div className="no-data placeholder-card">
            <div className="placeholder-icon">💡</div>
            <h3>Módulo de Sugerido Inteligente de Compras</h3>
            <p>Selecciona los filtros deseados (Proveedor, Categoría, Días de Análisis o Lead Time) y haz clic en el botón <strong>"🔍 Calcular Sugerido"</strong> para iniciar el análisis.</p>
          </div>
        ) : suggestions.length > 0 ? (
          <div className="table-container">
            <table className="suggestion-table">
              <thead>
                <tr>
                  <th onClick={() => requestSort('name')} className="sortable">Producto {getSortIcon('name')}</th>
                  <th onClick={() => requestSort('supplier')} className="sortable">Proveedor {getSortIcon('supplier')}</th>
                  <th onClick={() => requestSort('urgency')} className="sortable">Urgencia {getSortIcon('urgency')}</th>
                  <th onClick={() => requestSort('totalStock')} className="sortable">Existencias (Almacenes) {getSortIcon('totalStock')}</th>
                  <th title="Pendiente de recibir en Órdenes de Compra abiertas (draft/enviada/parcial). Ya descuenta del sugerido." onClick={() => requestSort('inTransit')} className="sortable">🚚 En Tránsito {getSortIcon('inTransit')}</th>
                  <th title="Promedio de unidades vendidas por día (unificando ERP actual e históricos SQL)" onClick={() => requestSort('combinedVelocity')} className="sortable">Prom. Venta Diaria {getSortIcon('combinedVelocity')}</th>
                  <th onClick={() => requestSort('projectedMonthlySales')} className="sortable">Venta Proy. (Mes) {getSortIcon('projectedMonthlySales')}</th>
                  <th onClick={() => requestSort('targetStock')} className="sortable">Stock Obj. {getSortIcon('targetStock')}</th>
                  <th onClick={() => requestSort('suggested')} className="sortable">🛒 Sugerido {getSortIcon('suggested')}</th>
                </tr>
              </thead>
              <tbody>
                {sortedSuggestions.map((s) => (
                  <tr key={s.id} className={`row-${s.urgency}`}>
                    <td>
                      <div className="prod-name">{s.name}</div>
                      <div className="prod-code">{s.code}</div>
                    </td>
                    <td>
                       <span className="supplier-name">{getSupplierName(s.supplier)}</span>
                    </td>
                    <td>
                       <span className={`badge badge-${s.urgency}`}>
                         {s.urgency === 'high' ? 'Crítica' : s.urgency === 'medium' ? 'Media' : 'Baja'}
                       </span>
                    </td>
                    <td>
                       <div className="stock-breakdown">
                         <div className="stock-total-badge">
                           Disp: <strong>{s.totalStock ?? ((s.stockMain || 0) + (s.stockReception || 0) + (s.stockShowroom || 0))}</strong>
                         </div>
                         <div className="stock-detail-pills">
                           <span className="stock-pill main" title="Stock en Sala de Ventas">Sala: {s.stockMain || 0}</span>
                           <span className="stock-pill rec" title="Stock en Recepción">Rec: {s.stockReception || 0}</span>
                           <span className="stock-pill show" title="Stock en Showroom">Show: {s.stockShowroom || 0}</span>
                         </div>
                       </div>
                    </td>
                    <td className="center-text">{s.inTransit || 0}</td>
                    <td className="center-text highlight-col">{s.combinedVelocity}</td>
                    <td className="center-text">{s.projectedMonthlySales}</td>
                    <td className="center-text">{s.targetStock}</td>
                    <td className="cell-suggested editable">
                      <input 
                        type="number" 
                        min="0"
                        value={s.suggested}
                        onChange={(e) => handleSuggestionChange(s.id, e.target.value)}
                        className="input-suggested"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="no-data">
             {loading ? 'Consultando historial de ventas y stock...' : 'No se encontraron productos que requieran reposición.'}
          </div>
        )}
      </div>
    </div>
  );
};

export default PurchaseSuggestionView;
