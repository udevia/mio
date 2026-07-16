import React, { useState, useEffect } from 'react';

const ReportingCentral: React.FC = () => {
  const [activeTab, setActiveTab] = useState('price-list');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<any[]>([]);
  const [sortConfig, setSortConfig] = useState<{ key: string, direction: 'asc' | 'desc' }>({ key: 'title', direction: 'asc' });
  const [filters, setFilters] = useState<any>({
    startDate: new Date(new Date().setDate(new Date().getDate() - 30)).toISOString().split('T')[0],
    endDate: new Date().toISOString().split('T')[0],
    productId: '',
    clientId: '',
    supplierId: '',
  });

  const fetchData = async () => {
    setLoading(true);
    setData([]); // Limpiar datos previos para evitar errores de renderizado
    try {
      const endpoint = activeTab === 'sales-product' ? 'sales-by-product' : 
                       activeTab === 'sales-client' ? 'sales-by-client' :
                       activeTab === 'price-list' ? 'price-list' : 'purchases-summary';
      
      const queryParams: any = { ...filters };
      // Limpiar filtros no pertenecientes al reporte actual para evitar ruido en URL
      if (activeTab !== 'sales-product') delete queryParams.productId;
      if (activeTab !== 'sales-client') delete queryParams.clientId;
      if (activeTab !== 'purchases') delete queryParams.supplierId;
      if (activeTab === 'price-list') {
        delete queryParams.startDate;
        delete queryParams.endDate;
      }

      const qs = new URLSearchParams(queryParams);
      const res = await fetch(`/api/reports/${endpoint}?${qs.toString()}`);
      if (res.ok) {
        const json = await res.json();
        setData(Array.isArray(json) ? json : []);
      } else {
        setData([]);
      }
    } catch (err) {
      console.error("Error fetching report data:", err);
      setData([]);
    }
    setLoading(false);
  };

  useEffect(() => {
    // Reset sort when changing tab
    const defaultSort = activeTab === 'price-list' ? 'title' : (activeTab === 'purchases' ? 'date' : 'totalUsd');
    setSortConfig({ key: defaultSort, direction: activeTab === 'price-list' ? 'asc' : 'desc' });
    fetchData();
  }, [activeTab, filters.startDate, filters.endDate, filters.productId, filters.clientId, filters.supplierId]);

  const handleSort = (key: string) => {
    let direction: 'asc' | 'desc' = 'desc';
    if (sortConfig.key === key && sortConfig.direction === 'desc') {
      direction = 'asc';
    }
    setSortConfig({ key, direction });
  };

  const getSortedData = () => {
    const sorted = [...data];
    sorted.sort((a, b) => {
      let valA = a[sortConfig.key];
      let valB = b[sortConfig.key];
      
      if (typeof valA === 'string' && !isNaN(Date.parse(valA))) {
        valA = new Date(valA).getTime();
        valB = new Date(valB).getTime();
      }

      if (valA < valB) return sortConfig.direction === 'asc' ? -1 : 1;
      if (valA > valB) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
    return sorted;
  };

  const getReportTitle = () => {
    if (activeTab === 'sales-product') return 'Reporte de Ventas por Producto';
    if (activeTab === 'sales-client') return 'Reporte de Ventas por Cliente';
    if (activeTab === 'price-list') return 'Lista de Precios Vigente';
    if (activeTab === 'purchases') return 'Reporte de Compras';
    return 'Modulo de Reportes';
  };

  const renderTable = () => {
    if (loading) return <div style={{ padding: '40px', textAlign: 'center', fontSize: '18px', color: '#666' }}>Cargando analíticas...</div>;
    if (data.length === 0) return <div style={{ padding: '40px', textAlign: 'center', color: '#888' }}>No hay datos para este período.</div>;

    const sortedData = getSortedData();

    switch (activeTab) {
      case 'sales-product':
        return (
          <table className="report-table">
            <thead>
              <tr>
                <th onClick={() => handleSort('title')} style={{ cursor: 'pointer' }}>Producto / SKU {sortConfig.key === 'title' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : ''}</th>
                <th onClick={() => handleSort('quantity')} style={{ textAlign: 'center', cursor: 'pointer' }}>Cant. Vendida {sortConfig.key === 'quantity' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : ''}</th>
                <th onClick={() => handleSort('totalUsd')} style={{ textAlign: 'right', cursor: 'pointer' }}>Total USD {sortConfig.key === 'totalUsd' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : ''}</th>
                <th onClick={() => handleSort('orderCount')} style={{ textAlign: 'center', cursor: 'pointer' }}>Frecuencia {sortConfig.key === 'orderCount' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : ''}</th>
              </tr>
            </thead>
            <tbody>
              {sortedData.map((item: any, i) => (
                <tr key={i}>
                  <td style={{ fontWeight: '600' }}>{item.title}</td>
                  <td style={{ textAlign: 'center' }}>{(item.quantity || 0).toFixed(2)}</td>
                  <td style={{ textAlign: 'right', color: '#2b8a3e', fontWeight: 'bold' }}>${(item.totalUsd || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                  <td style={{ textAlign: 'center' }}>{item.orderCount || 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      case 'sales-client':
        return (
          <table className="report-table">
            <thead>
              <tr>
                <th onClick={() => handleSort('name')} style={{ cursor: 'pointer' }}>Cliente / Razón Social {sortConfig.key === 'name' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : ''}</th>
                <th onClick={() => handleSort('orderCount')} style={{ textAlign: 'center', cursor: 'pointer' }}>Pedidos {sortConfig.key === 'orderCount' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : ''}</th>
                <th onClick={() => handleSort('items')} style={{ textAlign: 'center', cursor: 'pointer' }}>Items {sortConfig.key === 'items' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : ''}</th>
                <th onClick={() => handleSort('totalUsd')} style={{ textAlign: 'right', cursor: 'pointer' }}>Total Facturado (USD) {sortConfig.key === 'totalUsd' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : ''}</th>
              </tr>
            </thead>
            <tbody>
              {sortedData.map((item: any, i) => (
                <tr key={i}>
                  <td style={{ fontWeight: '600' }}>{item.name}</td>
                  <td style={{ textAlign: 'center' }}>{item.orderCount}</td>
                  <td style={{ textAlign: 'center' }}>{item.items}</td>
                  <td style={{ textAlign: 'right', color: '#2b8a3e', fontWeight: 'bold' }}>${(item.totalUsd || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      case 'price-list':
        return (
          <table className="report-table">
            <thead>
              <tr>
                <th onClick={() => handleSort('code')} style={{ cursor: 'pointer' }}>Código {sortConfig.key === 'code' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : ''}</th>
                <th onClick={() => handleSort('title')} style={{ cursor: 'pointer' }}>Producto {sortConfig.key === 'title' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : ''}</th>
                <th onClick={() => handleSort('category')} style={{ cursor: 'pointer' }}>Categoría {sortConfig.key === 'category' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : ''}</th>
                <th onClick={() => handleSort('price')} style={{ textAlign: 'right', cursor: 'pointer' }}>Precio Venta (USD) {sortConfig.key === 'price' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : ''}</th>
              </tr>
            </thead>
            <tbody>
              {sortedData.map((item: any, i) => (
                <tr key={i}>
                  <td style={{ fontSize: '12px', color: '#666' }}>{item.code}</td>
                  <td style={{ fontWeight: '600' }}>{item.title}</td>
                  <td>{item.category}</td>
                  <td style={{ textAlign: 'right', fontWeight: 'bold', color: '#228be6' }}>${item.price.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      case 'purchases':
        return (
          <table className="report-table">
            <thead>
              <tr>
                <th onClick={() => handleSort('date')} style={{ cursor: 'pointer' }}>Fecha {sortConfig.key === 'date' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : ''}</th>
                <th onClick={() => handleSort('invoice')} style={{ cursor: 'pointer' }}>Factura # {sortConfig.key === 'invoice' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : ''}</th>
                <th onClick={() => handleSort('supplier')} style={{ cursor: 'pointer' }}>Proveedor {sortConfig.key === 'supplier' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : ''}</th>
                <th style={{ textAlign: 'center' }}>Estado</th>
                <th onClick={() => handleSort('total')} style={{ textAlign: 'right', cursor: 'pointer' }}>Total ($) {sortConfig.key === 'total' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : ''}</th>
              </tr>
            </thead>
            <tbody>
              {sortedData.map((item: any, i) => (
                <tr key={i}>
                  <td>{new Date(item.date).toLocaleDateString()}</td>
                  <td style={{ fontWeight: 'bold' }}>{item.invoice}</td>
                  <td>{item.supplier}</td>
                  <td style={{ textAlign: 'center' }}>
                     <span style={{ 
                       padding: '4px 8px', 
                       borderRadius: '4px', 
                       fontSize: '11px', 
                       fontWeight: 'bold',
                       background: item.status === 'completed' ? '#ebfbee' : '#fff9db',
                       color: item.status === 'completed' ? '#2b8a3e' : '#f59f00'
                     }}>
                       {item.status === 'completed' ? 'COMPLETADA' : 'BORRADOR'}
                     </span>
                  </td>
                  <td style={{ textAlign: 'right', fontWeight: 'bold' }}>${(item.total || 0).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      default:
        return null;
    }
  };

  return (
    <div className="reporting-container">
      <style>{`
        .reporting-container { padding: 30px; font-family: 'Inter', system-ui, sans-serif; background: #f8f9fa; min-height: 100vh; }
        .report-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 30px; }
        .report-title { margin: 0; font-size: 28px; color: #1a1b1e; font-weight: 800; letter-spacing: -0.5px; }
        
        .filter-bar { background: white; padding: 20px; border-radius: 12px; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1); display: flex; gap: 20px; align-items: flex-end; margin-bottom: 30px; }
        .filter-group { display: flex; flex-direction: column; gap: 6px; }
        .filter-group label { font-size: 12px; font-weight: 700; color: #495057; text-transform: uppercase; }
        .filter-group input { padding: 10px; border: 1px solid #dee2e6; border-radius: 8px; font-size: 14px; outline: none; transition: border 0.2s; }
        .filter-group input:focus { border-color: #228be6; }
        
        .tabs { display: flex; gap: 10px; margin-bottom: 20px; border-bottom: 2px solid #dee2e6; padding-bottom: 0px; }
        .tab { padding: 12px 20px; cursor: pointer; font-weight: 600; color: #868e96; border-bottom: 3px solid transparent; transition: all 0.2s; }
        .tab:hover { color: #495057; }
        .tab.active { color: #228be6; border-bottom-color: #228be6; }
        
        .report-card { background: white; border-radius: 12px; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1); overflow: hidden; }
        .report-table { width: 100%; border-collapse: collapse; }
        .report-table th { background: #f8f9fa; padding: 15px; text-align: left; font-size: 13px; font-weight: 700; color: #495057; border-bottom: 2px solid #dee2e6; }
        .report-table td { padding: 15px; font-size: 14px; color: #343a40; border-bottom: 1px solid #f1f3f5; }
        .report-table tr:hover { background: #f8f9fa; }
        
        .btn-print { background: #228be6; color: white; border: none; padding: 12px 24px; border-radius: 8px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 8px; transition: transform 0.1s; }
        .btn-print:active { transform: scale(0.98); }

        @media print {
          .filter-bar, .tabs, .btn-print, .report-sidebar { display: none !important; }
          .reporting-container { padding: 0; background: white; }
          .report-card { box-shadow: none; border: 1px solid #eee; }
          .report-title { margin-bottom: 40px; text-align: center; }
          .report-table th { background: #eee !important; color: black !important; }
        }
      `}</style>
      
      <div className="report-header">
        <div>
          <h1 className="report-title">{getReportTitle()}</h1>
          <p style={{ margin: '5px 0 0', color: '#868e96' }}>Loan Mayorista - Módulo de Reportes</p>
        </div>
        <button className="btn-print" onClick={() => window.print()}>
          🖨️ Imprimir Reporte
        </button>
      </div>

      <div className="filter-bar">
        {activeTab !== 'price-list' && (
          <>
            <div className="filter-group">
              <label>Desde</label>
              <input 
                type="date" 
                value={filters.startDate}
                onChange={(e) => setFilters({...filters, startDate: e.target.value})}
              />
            </div>
            <div className="filter-group">
              <label>Hasta</label>
              <input 
                type="date" 
                value={filters.endDate}
                onChange={(e) => setFilters({...filters, endDate: e.target.value})}
              />
            </div>
          </>
        )}

        {activeTab === 'sales-product' && (
          <div className="filter-group">
            <label>Filtrar por ID Producto</label>
            <input 
              type="text" 
              placeholder="ID del producto..."
              value={filters.productId}
              onChange={(e) => setFilters({...filters, productId: e.target.value})}
            />
          </div>
        )}

        {activeTab === 'sales-client' && (
          <div className="filter-group">
            <label>Filtrar por ID Cliente</label>
            <input 
              type="text" 
              placeholder="ID del usuario..."
              value={filters.clientId}
              onChange={(e) => setFilters({...filters, clientId: e.target.value})}
            />
          </div>
        )}

        {activeTab === 'purchases' && (
          <div className="filter-group">
            <label>Filtrar por ID Proveedor</label>
            <input 
              type="text" 
              placeholder="ID del proveedor..."
              value={filters.supplierId}
              onChange={(e) => setFilters({...filters, supplierId: e.target.value})}
            />
          </div>
        )}

        <div style={{ flex: 1 }}></div>
        <div style={{ color: '#868e96', fontSize: '13px' }}>
          {data.length} registros encontrados
        </div>
      </div>

      <div className="tabs">
        <div className={`tab ${activeTab === 'price-list' ? 'active' : ''}`} onClick={() => setActiveTab('price-list')}>Lista de Precios</div>
        <div className={`tab ${activeTab === 'sales-product' ? 'active' : ''}`} onClick={() => setActiveTab('sales-product')}>Ventas por Producto</div>
        <div className={`tab ${activeTab === 'sales-client' ? 'active' : ''}`} onClick={() => setActiveTab('sales-client')}>Ventas por Cliente</div>
        <div className={`tab ${activeTab === 'purchases' ? 'active' : ''}`} onClick={() => setActiveTab('purchases')}>Resumen de Compras</div>
      </div>

      <div className="report-card">
        {renderTable()}
      </div>
    </div>
  );
};

export default ReportingCentral;
