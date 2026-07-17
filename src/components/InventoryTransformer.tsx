import React, { useState, useEffect } from 'react';

const InventoryTransformer: React.FC = () => {
  const [suggestions, setSuggestions] = useState([]);
  const [manualProducts, setManualProducts] = useState([]);
  const [ordersList, setOrdersList] = useState([]);
  const [activeOrderId, setActiveOrderId] = useState(null);
  const [showPending, setShowPending] = useState(false);
  const [isExecuted, setIsExecuted] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [message, setMessage] = useState({ text: '', type: '' });
  const [batchResult, setBatchResult] = useState(null);
  const [sortConfig, setSortConfig] = useState({ key: 'title', direction: 'asc' });


  useEffect(() => {
    fetchSuggestions();
    fetchOrders();
  }, []);

  const startNew = () => {
    setSuggestions([]);
    setManualProducts([]);
    setActiveOrderId(null);
    setIsExecuted(false);
    setMessage({ text: '', type: '' });
    fetchSuggestions();
  };

  const cleanEmptyBulks = (items) => {
    const emptyOnes = items.filter(it => (Number(it.bulkProduct.stockMain) || 0) <= 0);
    const validOnes = items.filter(it => (Number(it.bulkProduct.stockMain) || 0) > 0);

    if (emptyOnes.length > 0) {
      const names = emptyOnes.map(it => it.unitProduct.title).join('\n• ');
      alert(`Los siguientes productos han sido eliminados de la lista de la orden por no contar con inventario en bultos:\n\n• ${names}`);
    }

    return validOnes;
  };

  const fetchSuggestions = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/inventory-transformation/suggestions');
      if (res.ok) {
        const data = await res.json();
        const formatted = data.suggestions.map(s => ({
          ...s,
          toTransform: s.suggestedBulks
        }));
        setSuggestions(cleanEmptyBulks(formatted));
      }
    } catch (err) {
      console.error(err);
    }
    setLoading(false);
  };

  const fetchOrders = async () => {
    try {
      const res = await fetch('/api/inventory-transformation/orders');
      if (res.ok) {
        const data = await res.json();
        setOrdersList(data.orders || []);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const loadOrder = (order) => {
    setActiveOrderId(order.id);
    const itms = order.items.map(it => ({
      unitProduct: it.unitProduct,
      bulkProduct: it.bulkProduct,
      unitsPerBulto: it.unitsPerBulto,
      toTransform: it.qtyToTransform,
      isManual: true,
      demand7Days: order.status === 'completed' ? 'Ejecutada' : 'Orden Guardada'
    }));
    setManualProducts(order.status === 'completed' ? itms : cleanEmptyBulks(itms));
    setSuggestions([]);
    setShowPending(false);
    setIsExecuted(order.status === 'completed');
    setMessage({ text: '', type: '' });
  };

  const saveDraft = async () => {
    const all = [...suggestions, ...manualProducts].filter(p => p.toTransform > 0);
    if (all.length === 0) return alert('No hay items para guardar.');

    setProcessing(true);
    try {
      const res = await fetch('/api/inventory-transformation/save-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: all.map(p => ({
            unitId: p.unitProduct.id,
            bulkId: p.bulkProduct.id,
            qtyToTransform: p.toTransform,
            unitsPerBulto: p.unitProduct.unitsPerBulto
          })),
          notes: 'Generado desde el panel de transformación'
        })
      });
      if (res.ok) {
        const data = await res.json();
        alert(`Borrador guardado con éxito (ID: ${data.orderId}). Imprima la hoja de trabajo.`);
        fetchOrders();
        printDocument();
      }
    } catch (err) {
      alert('Error guardando borrador');
    }
    setProcessing(false);
  };

  const executeTransformations = async () => {
    const all = [...suggestions, ...manualProducts].filter(p => p.toTransform > 0);
    if (all.length === 0) return;

    if (!window.confirm("¿Confirmar ejecución final? Se recalculará e inyectará el stock en el Kardex.")) return;

    setProcessing(true);
    try {
      const res = await fetch('/api/inventory-transformation/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: activeOrderId,
          transformations: all.map(p => ({
            unitId: p.unitProduct.id,
            bulkId: p.bulkProduct.id,
            qtyToTransform: p.toTransform,
            unitsPerBulto: p.unitProduct.unitsPerBulto
          }))
        })
      });

      if (res.ok) {
        const data = await res.json();
        setBatchResult(data);
        setMessage({ text: 'Inventario actualizado correctamente. Imprimiendo comprobante...', type: 'success' });
        setIsExecuted(true);
        fetchOrders();
        setTimeout(() => window.print(), 500);
      } else {
        const err = await res.json();
        alert(`Error: ${err.error}`);
      }
    } catch (err) {
      alert('Error de conexión.');
    }
    setProcessing(false);
  };

  const searchManualProduct = async (val) => {
    setSearchTerm(val);
    if (val.length < 3) {
      setSearchResults([]);
      return;
    }
    try {
      const res = await fetch(`/api/inventory-transformation/manual-search?q=${val}`);
      if (res.ok) {
        const data = await res.json();
        setSearchResults(data.docs || []);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const addManualProduct = (prod) => {
    if (suggestions.find(s => s.unitProduct.id === prod.id) || manualProducts.find(m => m.unitProduct.id === prod.id)) {
      return alert('Ya está en la lista.');
    }

    const bulkStock = prod.bultoVariant?.stockMain || 0;
    if (bulkStock <= 0) {
      return alert(`No hay inventario disponible en el bulto (${prod.bultoVariant?.sku || 'N/A'}) para realizar la transformación.`);
    }

    setManualProducts([...manualProducts, {
      unitProduct: prod,
      bulkProduct: prod.bultoVariant,
      unitsPerBulto: prod.unitsPerBulto,
      toTransform: 1,
      isManual: true,
      demand7Days: 'Carga Manual'
    }]);
    setSearchResults([]);
    setSearchTerm('');
  };

  const updateQuantity = (id, val, isManual) => {
    const v = parseInt(val) || 0;
    const updateFn = (list) => list.map(p => {
      if (p.unitProduct.id === id) {
        const limit = p.bulkProduct.stockMain || 0;
        if (v > limit) {
          alert(`Cantidad excedida. Solo hay ${limit} bultos disponibles.`);
          return { ...p, toTransform: limit };
        }
        return { ...p, toTransform: v };
      }
      return p;
    });

    if (isManual) setManualProducts(updateFn(manualProducts));
    else setSuggestions(updateFn(suggestions));
  };

  const deleteOrder = async (id) => {
    if (!window.confirm('¿Eliminar este borrador permanentemente?')) return;
    try {
      const res = await fetch(`/api/inventory-transformation/order/${id}`, { method: 'DELETE' });
      if (res.ok) {
        alert('Borrador eliminado.');
        fetchOrders();
      }
    } catch (err) {
      alert('Error al intentar eliminar.');
    }
  };

  const reprintOrder = (order) => {
    const itms = order.items.map(it => ({
      unitProduct: it.unitProduct,
      bulkProduct: it.bulkProduct,
      unitsPerBulto: it.unitsPerBulto,
      toTransform: it.qtyToTransform,
      isManual: true,
      demand7Days: 'Re-impresión'
    }));

    setManualProducts(itms);
    setSuggestions([]);
    setActiveOrderId(order.id);
    setIsExecuted(order.status === 'completed');
    setShowPending(false);

    setTimeout(() => {
      window.print();
    }, 300);
  };

  const removeItem = (id, isManual) => {
    if (isManual) setManualProducts(manualProducts.filter(p => p.unitProduct.id !== id));
    else setSuggestions(suggestions.filter(p => p.unitProduct.id !== id));
  };

  const printDocument = () => window.print();

  const fmtInv = (num: any) => {
    const val = Number(num) || 0;
    return val % 1 === 0 ? val : parseFloat(val.toFixed(4));
  };

  const fmtAvg = (num: any) => {
    const val = Number(num) || 0;
    return val.toFixed(2);
  };

  const requestSort = (key) => {
    let direction = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const sortedItems = React.useMemo(() => {
    let sortableItems = [...suggestions, ...manualProducts];
    if (sortConfig.key !== null) {
      sortableItems.sort((a, b) => {
        let aValue, bValue;
        switch (sortConfig.key) {
          case 'title': aValue = a.unitProduct.title; bValue = b.unitProduct.title; break;
          case 'stockUnit': aValue = Number(a.unitProduct.stockMain) || 0; bValue = Number(b.unitProduct.stockMain) || 0; break;
          case 'avgSales': aValue = Number(a.avgDailySales) || 0; bValue = Number(b.avgDailySales) || 0; break;
          case 'demand': aValue = Number(a.demand7Days) || 0; bValue = Number(b.demand7Days) || 0; break;
          case 'stockBulk': aValue = Number(a.bulkProduct.stockMain) || 0; bValue = Number(b.bulkProduct.stockMain) || 0; break;
          case 'toTransform': aValue = Number(a.toTransform) || 0; bValue = Number(b.toTransform) || 0; break;
          default: return 0;
        }
        if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
        if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
      });
    }
    return sortableItems;
  }, [suggestions, manualProducts, sortConfig]);

  const getSortIcon = (key) => {
    if (sortConfig.key !== key) return ' ↕️';
    return sortConfig.direction === 'asc' ? ' 🔼' : ' 🔽';
  };

  const allItems = sortedItems;

  const totalBulks = allItems.reduce((sum, it) => sum + (Number(it.toTransform) || 0), 0);
  const totalSKUs = allItems.filter(it => it.toTransform > 0).length;

  const activeOrderObj = ordersList.find(o => o.id === activeOrderId);
  const printDate = activeOrderObj?.createdAt ? new Date(activeOrderObj.createdAt).toLocaleString() : new Date().toLocaleString();

  return (
    <div style={{ padding: '40px', fontFamily: 'sans-serif', background: '#f8f9fa', minHeight: '100vh' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px', borderBottom: '1px solid #ddd', paddingBottom: '20px' }}>
        <div>
          <h1 style={{ margin: 0 }}>📦 Transformaciones Bulto → Detal</h1>
          <p style={{ color: '#666', marginTop: '5px' }}>Gestione el fraccionamiento de bultos a unidades según demanda.</p>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button onClick={startNew} style={{ padding: '10px 15px', borderRadius: '6px', border: '1px solid #ddd', cursor: 'pointer', background: '#fff' }}>
            ✨ Nueva Transformación
          </button>
          <button onClick={() => setShowPending(!showPending)} style={{ padding: '10px 15px', borderRadius: '6px', border: '1px solid #ddd', cursor: 'pointer', background: showPending ? '#eee' : '#fff' }}>
            📂 Ver Historial ({ordersList.length})
          </button>
          <button onClick={saveDraft} disabled={processing || allItems.length === 0 || isExecuted} style={{ padding: '10px 15px', background: '#1c7ed6', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', opacity: (processing || allItems.length === 0 || isExecuted) ? 0.5 : 1 }}>
            💾 Guardar Borrador e Imprimir
          </button>
          <button onClick={executeTransformations} disabled={processing || allItems.length === 0 || isExecuted} style={{ padding: '10px 15px', background: '#2b8a3e', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', opacity: (processing || allItems.length === 0 || isExecuted) ? 0.5 : 1 }}>
            ✅ Finalizar y Aplicar Kardex
          </button>
        </div>
      </header>

      {showPending && (
        <div className="no-print" style={{ background: '#fff', padding: '20px', borderRadius: '8px', boxShadow: '0 4px 12px rgba(0,0,0,0.1)', marginBottom: '30px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
            <h3 style={{ margin: 0 }}>📋 Historial de Órdenes</h3>
            <button onClick={() => setShowPending(false)} style={{ border: 'none', background: 'none', fontSize: '20px', cursor: 'pointer' }}>×</button>
          </div>
          {ordersList.length === 0 ? <p>No hay órdenes registradas.</p> : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '15px' }}>
              {ordersList.map(o => (
                <div key={o.id} style={{ border: '1px solid #eee', padding: '15px', borderRadius: '6px', background: activeOrderId === o.id ? '#e7f5ff' : '#fff' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <strong>ID: {o.id}</strong>
                    <span style={{ fontSize: '11px', padding: '2px 6px', borderRadius: '4px', background: o.status === 'completed' ? '#d3f9d8' : '#fff3cd', color: o.status === 'completed' ? '#2b8a3e' : '#f59f00' }}>
                      {o.status === 'completed' ? 'Completada' : 'Pendiente'}
                    </span>
                  </div>
                  <small style={{ color: '#888' }}>{new Date(o.createdAt).toLocaleString()}</small><br />
                  <div style={{ display: 'flex', gap: '5px', marginTop: '10px' }}>
                    <button onClick={() => loadOrder(o)} style={{ flex: 1, padding: '6px', cursor: 'pointer', background: '#fff', border: '1px solid #1c7ed6', color: '#1c7ed6', borderRadius: '4px' }}>Ver</button>
                    <button onClick={() => reprintOrder(o)} style={{ padding: '6px', cursor: 'pointer', background: '#fff', border: '1px solid #868e96', borderRadius: '4px' }}>🖨️</button>
                    {o.status === 'pending' && <button onClick={() => deleteOrder(o.id)} style={{ padding: '6px', cursor: 'pointer', background: '#fff', border: '1px solid #fa5252', color: '#fa5252', borderRadius: '4px' }}>🗑️</button>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {message.text && (
        <div style={{ padding: '15px', background: '#ebfbee', color: '#2b8a3e', borderRadius: '6px', marginBottom: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{message.text}</span>
          <button onClick={printDocument} style={{ padding: '5px 15px', cursor: 'pointer' }}>🖨️ Re-Imprimir Comprobante</button>
        </div>
      )}

      <section style={{ marginBottom: '30px', position: 'relative' }} className="no-print">
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => searchManualProduct(e.target.value)}
          placeholder="🔍 Buscar y agregar producto manualmente..."
          style={{ width: '100%', padding: '12px', borderRadius: '6px', border: '1px solid #ccc' }}
        />
        {searchResults.length > 0 && (
          <div style={{ position: 'absolute', top: '50px', left: 0, right: 0, background: '#fff', zIndex: 100, boxShadow: '0 4px 12px rgba(0,0,0,0.1)', borderRadius: '6px' }}>
            {searchResults.map(p => (
              <div key={p.id} onClick={() => addManualProduct(p)} style={{ padding: '10px 15px', borderBottom: '1px solid #f0f0f0', cursor: 'pointer' }}>
                {p.title} ({p.sku})
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="print-area" style={{ background: '#fff', padding: '20px', borderRadius: '8px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
        {activeOrderId && <div style={{ marginBottom: '20px', padding: '10px', background: isExecuted ? '#d3f9d8' : '#fff9db', border: `1px solid ${isExecuted ? '#2b8a3e' : '#fab005'}`, borderRadius: '6px' }} className="no-print">
          {isExecuted ? '✅ Visualizando Orden Completada: ' : '⚠️ Editando Orden Pendiente: '} <strong>{activeOrderId}</strong>
        </div>}

        <div className="no-print" style={{ marginBottom: '15px', padding: '10px', background: '#e9fac8', borderRadius: '6px', display: 'inline-block', fontWeight: 'bold' }}>
          📊 Resumen: {totalBulks} Bultos | {totalSKUs} SKUs activos
        </div>

        <div className="no-print">
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '2px solid #eee' }}>
                <th onClick={() => requestSort('title')} style={{ padding: '12px', cursor: 'pointer', userSelect: 'none' }}>Producto Detal {getSortIcon('title')}</th>
                <th onClick={() => requestSort('stockUnit')} style={{ padding: '12px', textAlign: 'center', cursor: 'pointer', userSelect: 'none' }}>Stock Act. {getSortIcon('stockUnit')}</th>
                <th onClick={() => requestSort('avgSales')} style={{ padding: '12px', textAlign: 'center', cursor: 'pointer', userSelect: 'none' }}>Venta Prom. Diaria {getSortIcon('avgSales')}</th>
                <th onClick={() => requestSort('demand')} style={{ padding: '12px', textAlign: 'center', cursor: 'pointer', userSelect: 'none' }}>Demanda (7 d.) {getSortIcon('demand')}</th>
                <th style={{ padding: '12px' }}>Producto Bulto</th>
                <th onClick={() => requestSort('stockBulk')} style={{ padding: '12px', textAlign: 'center', cursor: 'pointer', userSelect: 'none' }}>Stock Bulto {getSortIcon('stockBulk')}</th>
                <th onClick={() => requestSort('toTransform')} style={{ padding: '12px', textAlign: 'center', cursor: 'pointer', userSelect: 'none' }}>Bultos a Pasar {getSortIcon('toTransform')}</th>
                <th style={{ padding: '12px', textAlign: 'center' }}>Unid. a Entrar</th>
                <th style={{ padding: '12px', textAlign: 'center' }}>Stock Proy.</th>
                <th style={{ padding: '12px', textAlign: 'center' }}>Acción</th>
              </tr>
            </thead>
            <tbody>
              {allItems.length === 0 && !loading && <tr><td colSpan={10} style={{ padding: '30px', textAlign: 'center', color: '#999' }}>No hay sugerencias. Usa el buscador arriba para agregar productos manualmente.</td></tr>}
              {loading && <tr><td colSpan={10} style={{ padding: '30px', textAlign: 'center', color: '#666' }}>Calculando sugerencias basadas en ventas históricas...</td></tr>}
              {allItems.map((item, idx) => (
                <tr key={idx} style={{ borderBottom: '1px solid #f0f0f0', background: item.isManual ? '#fffcf0' : '#fff' }}>
                  <td style={{ padding: '12px' }}><strong>{item.unitProduct.title}</strong><br /><small>{item.unitProduct.sku}</small></td>
                  <td style={{ padding: '12px', textAlign: 'center' }}>{fmtInv(item.unitProduct.stockMain)}</td>
                  <td style={{ padding: '12px', textAlign: 'center', color: '#666' }}>{fmtAvg(item.avgDailySales)}</td>
                  <td style={{ padding: '12px', textAlign: 'center', fontWeight: 'bold' }}>{fmtInv(item.demand7Days)}</td>
                  <td style={{ padding: '12px' }}>{item.bulkProduct.title}</td>
                  <td style={{ padding: '12px', textAlign: 'center' }}>{fmtInv(item.bulkProduct.stockMain)}</td>
                  <td style={{ padding: '12px', textAlign: 'center' }}>
                    <input type="number" disabled={isExecuted} value={item.toTransform} onChange={(e) => updateQuantity(item.unitProduct.id, e.target.value, item.isManual)} style={{ width: '60px', textAlign: 'center', border: item.toTransform > item.bulkProduct.stockMain ? '2px solid red' : '1px solid #ccc', opacity: isExecuted ? 0.7 : 1 }} />
                  </td>
                  <td style={{ padding: '12px', textAlign: 'center' }}>{fmtInv(item.toTransform * item.unitProduct.unitsPerBulto)}</td>
                  <td style={{ padding: '12px', textAlign: 'center', fontWeight: 'bold', color: '#2b8a3e' }}>{fmtInv((Number(item.unitProduct.stockMain) || 0) + (item.toTransform * item.unitProduct.unitsPerBulto))}</td>
                  <td style={{ padding: '12px', textAlign: 'center' }}>
                    {!isExecuted && (
                      <button onClick={() => removeItem(item.unitProduct.id, item.isManual)} style={{ padding: '4px 8px', background: 'none', border: '1px solid #fa5252', color: '#fa5252', borderRadius: '4px', cursor: 'pointer' }}>🗑️</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className={`only-print ${isExecuted ? 'letter-document' : 'thermal-ticket'}`}>
          {isExecuted ? (
            <div style={{ padding: '30px 20px', fontFamily: 'Arial, sans-serif' }}>
              <div style={{ textAlign: 'center', marginBottom: '30px' }}>
                <h1 style={{ margin: 0, fontSize: '24px' }}>COMPROBANTE DE TRANSFORMACIÓN DE INVENTARIO</h1>
                <p style={{ margin: '5px 0', fontSize: '14px', color: '#555' }}>
                  <strong>ID de Orden:</strong> {activeOrderId} | <strong>Fecha de Proceso:</strong> {printDate}
                </p>
                <div style={{ borderTop: '2px solid #000', width: '100%', margin: '15px 0' }}></div>
              </div>

              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                <thead>
                  <tr style={{ backgroundColor: '#f0f0f0', borderBottom: '2px solid #333' }}>
                    <th style={{ padding: '10px', textAlign: 'left', border: '1px solid #ddd' }}>Código Bulto</th>
                    <th style={{ padding: '10px', textAlign: 'left', border: '1px solid #ddd' }}>Descripción Bulto (Salida)</th>
                    <th style={{ padding: '10px', textAlign: 'center', border: '1px solid #ddd' }}>Cant. Bultos</th>
                    <th style={{ padding: '10px', textAlign: 'left', border: '1px solid #ddd' }}>Código Unidad</th>
                    <th style={{ padding: '10px', textAlign: 'left', border: '1px solid #ddd' }}>Descripción Unidad (Ingreso)</th>
                    <th style={{ padding: '10px', textAlign: 'center', border: '1px solid #ddd' }}>Cant. Unidades</th>
                  </tr>
                </thead>
                <tbody>
                  {allItems.filter(it => it.toTransform > 0).map((it, i) => (
                    <tr key={i} style={{ borderBottom: '1px solid #ddd' }}>
                      <td style={{ padding: '10px', border: '1px solid #ddd' }}>{it.bulkProduct.sku || it.bulkProduct.code || 'N/A'}</td>
                      <td style={{ padding: '10px', border: '1px solid #ddd' }}><strong>{it.bulkProduct.title}</strong></td>
                      <td style={{ padding: '10px', textAlign: 'center', border: '1px solid #ddd', fontWeight: 'bold', color: '#fa5252' }}>- {fmtInv(it.toTransform)}</td>
                      <td style={{ padding: '10px', border: '1px solid #ddd' }}>{it.unitProduct.sku || it.unitProduct.code || 'N/A'}</td>
                      <td style={{ padding: '10px', border: '1px solid #ddd' }}><strong>{it.unitProduct.title}</strong></td>
                      <td style={{ padding: '10px', textAlign: 'center', border: '1px solid #ddd', fontWeight: 'bold', color: '#2b8a3e' }}>+ {fmtInv(it.toTransform * it.unitProduct.unitsPerBulto)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div style={{ marginTop: '70px', display: 'flex', justifyContent: 'space-between' }}>
                <div style={{ width: '30%', textAlign: 'center', borderTop: '1px solid #000', paddingTop: '10px', fontSize: '14px' }}>
                  <strong>Preparado por</strong>
                </div>
                <div style={{ width: '30%', textAlign: 'center', borderTop: '1px solid #000', paddingTop: '10px', fontSize: '14px' }}>
                  <strong>Revisado por</strong>
                </div>
                <div style={{ width: '30%', textAlign: 'center', borderTop: '1px solid #000', paddingTop: '10px', fontSize: '14px' }}>
                  <strong>Recibido / Procesado por</strong>
                </div>
              </div>
            </div>
          ) : (
            <div>
              {/* TICKET 1: RETIRO BULTOS */}
              <div style={{ marginBottom: '50px', borderBottom: '3px dashed #000', paddingBottom: '30px' }}>
                <div style={{ textAlign: 'center', marginBottom: '15px' }}>
                  <h1 style={{ fontSize: '22px', margin: '0' }}>RETIRAR DE ALMACÉN</h1>
                  <div style={{ border: '2px solid #000', display: 'inline-block', padding: '2px 10px', marginTop: '5px', fontWeight: 'bold' }}>
                    {activeOrderId ? `ORDEN: ${activeOrderId}` : 'BORRADOR NUEVO'}
                  </div>
                  <p style={{ fontSize: '14px', fontWeight: 'bold', margin: '10px 0' }}>*** SOLO BULTOS / CAJAS ***</p>
                </div>

                <div style={{ borderTop: '1px solid #000', borderBottom: '1px solid #000', padding: '5px 0', marginBottom: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold' }}>
                    <span>PRODUCTO (BULTO)</span>
                    <span>CANT</span>
                  </div>
                </div>

                {allItems.filter(it => it.toTransform > 0).map((it, i) => (
                  <div key={i} style={{ marginBottom: '8px', fontSize: '14px' }}>
                    <div style={{ fontWeight: 'bold' }}>{it.bulkProduct.title}</div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '18px', fontWeight: '900' }}>x {fmtInv(it.toTransform)}</span>
                      <span>SKU: {it.bulkProduct.sku}</span>
                    </div>
                  </div>
                ))}

                <div style={{ marginTop: '20px', borderTop: '2px solid #000', paddingTop: '10px', fontSize: '16px', fontWeight: 'bold' }}>
                  TOTAL BULTOS: {totalBulks}<br />
                  TOTAL SKUS: {totalSKUs}
                </div>

                <div style={{ marginTop: '30px', textAlign: 'center' }}>
                  <div style={{ borderTop: '1px solid #000', width: '80%', margin: '0 auto 5px auto' }}></div>
                  <p style={{ margin: 0, fontSize: '12px' }}>DESPACHADO POR (FIRMA)</p>
                  <p style={{ fontSize: '10px', marginTop: '15px' }}>{printDate}</p>
                  <p style={{ fontSize: '11px', fontWeight: 'bold', marginTop: '5px' }}>-- BORRADOR OPERATIVO --</p>
                </div>
              </div>

              {/* TICKET 2: INGRESO DETAL */}
              <div style={{ paddingTop: '20px' }}>
                <div style={{ textAlign: 'center', marginBottom: '15px' }}>
                  <h1 style={{ fontSize: '22px', margin: '0' }}>INGRESAR A DETAL</h1>
                  <div style={{ border: '2px solid #000', display: 'inline-block', padding: '2px 10px', marginTop: '5px', fontWeight: 'bold' }}>
                    {activeOrderId ? `ORDEN: ${activeOrderId}` : 'BORRADOR NUEVO'}
                  </div>
                  <p style={{ fontSize: '14px', fontWeight: 'bold', margin: '10px 0' }}>*** UNIDADES FRACCIONADAS ***</p>
                </div>

                <div style={{ borderTop: '1px solid #000', borderBottom: '1px solid #000', padding: '5px 0', marginBottom: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold' }}>
                    <span>PRODUCTO (UNIDADES)</span>
                    <span>CANT</span>
                  </div>
                </div>

                {allItems.filter(it => it.toTransform > 0).map((it, i) => (
                  <div key={i} style={{ marginBottom: '8px', fontSize: '14px' }}>
                    <div style={{ fontWeight: 'bold' }}>{it.unitProduct.title}</div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '18px', fontWeight: '900' }}>x {fmtInv(it.toTransform * it.unitProduct.unitsPerBulto)}</span>
                      <span>SKU: {it.unitProduct.sku}</span>
                    </div>
                  </div>
                ))}

                <div style={{ marginTop: '20px', borderTop: '2px solid #000', paddingTop: '10px', fontSize: '16px', fontWeight: 'bold' }}>
                  TOTAL UNIDADES A INGRESAR: {allItems.reduce((sum, it) => sum + (Number(it.toTransform) * Number(it.unitProduct.unitsPerBulto) || 0), 0)}<br />
                  TOTAL SKUS: {totalSKUs}
                </div>

                <div style={{ marginTop: '30px', textAlign: 'center' }}>
                  <div style={{ borderTop: '1px solid #000', width: '80%', margin: '0 auto 5px auto' }}></div>
                  <p style={{ margin: 0, fontSize: '12px' }}>RECIBIDO POR (FIRMA)</p>
                  <p style={{ fontSize: '10px', marginTop: '15px' }}>{printDate}</p>
                  <p style={{ fontSize: '11px', fontWeight: 'bold', marginTop: '5px' }}>-- BORRADOR OPERATIVO --</p>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      <style dangerouslySetInnerHTML={{
        __html: `
        .only-print { display: none; }
        @media print {
          .no-print, header, button, .nav, .nav__group, aside { display: none !important; }
          .only-print { display: block !important; }
          .thermal-ticket { 
            width: 72mm; 
            margin: 0 auto; 
            padding: 0 4mm; 
            color: #000; 
            font-family: 'Courier New', Courier, monospace; 
            line-height: 1.2;
            box-sizing: border-box;
          }
          .letter-document {
            width: 100%;
            max-width: 210mm;
            margin: 0 auto;
            color: #000;
            box-sizing: border-box;
          }
          body { background: #fff !important; margin: 0; padding: 0; }
          .print-area { padding: 0 !important; box-shadow: none !important; background: transparent !important; }
          @page { margin: 0; }
        }
      `}} />
    </div>
  );
};

export default InventoryTransformer;
