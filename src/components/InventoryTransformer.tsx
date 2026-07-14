import React, { useState, useEffect } from 'react';

const InventoryTransformer: React.FC = () => {
  const [suggestions, setSuggestions] = useState([]);
  const [manualProducts, setManualProducts] = useState([]);
  const [pendingOrders, setPendingOrders] = useState([]);
  const [activeOrderId, setActiveOrderId] = useState(null);
  const [showPending, setShowPending] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [message, setMessage] = useState({ text: '', type: '' });
  const [batchResult, setBatchResult] = useState(null);
  const [sortConfig, setSortConfig] = useState({ key: 'title', direction: 'asc' });


  useEffect(() => {
    fetchSuggestions();
    fetchPendingOrders();
  }, []);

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

  const fetchPendingOrders = async () => {
    try {
      const res = await fetch('/api/inventory-transformation/pending-orders');
      if (res.ok) {
        const data = await res.json();
        setPendingOrders(data.orders || []);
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
      demand7Days: 'Orden Guardada'
    }));
    setManualProducts(cleanEmptyBulks(itms));
    setSuggestions([]);
    setShowPending(false);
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
        fetchPendingOrders();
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
        setMessage({ text: 'Inventario actualizado correctamente.', type: 'success' });
        setSuggestions([]);
        setManualProducts([]);
        setActiveOrderId(null);
        fetchPendingOrders();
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
        fetchPendingOrders();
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


  return (
    <div style={{ padding: '40px', fontFamily: 'sans-serif', background: '#f8f9fa', minHeight: '100vh' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px', borderBottom: '1px solid #ddd', paddingBottom: '20px' }}>
        <div>
          <h1 style={{ margin: 0 }}>📦 Transformaciones Bulto → Detal</h1>
          <p style={{ color: '#666', marginTop: '5px' }}>Gestione el fraccionamiento de bultos a unidades según demanda.</p>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button onClick={() => setShowPending(!showPending)} style={{ padding: '10px 15px', borderRadius: '6px', border: '1px solid #ddd', cursor: 'pointer', background: showPending ? '#eee' : '#fff' }}>
            📂 Ver Pendientes ({pendingOrders.length})
          </button>
          <button onClick={saveDraft} disabled={processing || allItems.length === 0} style={{ padding: '10px 15px', background: '#1c7ed6', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>
            💾 Guardar Borrador e Imprimir
          </button>
          <button onClick={executeTransformations} disabled={processing || allItems.length === 0} style={{ padding: '10px 15px', background: '#2b8a3e', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>
            ✅ Finalizar y Aplicar Kardex
          </button>
        </div>
      </header>

      {showPending && (
        <div style={{ background: '#fff', padding: '20px', borderRadius: '8px', boxShadow: '0 4px 12px rgba(0,0,0,0.1)', marginBottom: '30px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
            <h3 style={{ margin: 0 }}>📋 Órdenes Pendientes de Ejecución</h3>
            <button onClick={() => setShowPending(false)} style={{ border: 'none', background: 'none', fontSize: '20px', cursor: 'pointer' }}>×</button>
          </div>
          {pendingOrders.length === 0 ? <p>No hay órdenes pendientes.</p> : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '15px' }}>
              {pendingOrders.map(o => (
                <div key={o.id} style={{ border: '1px solid #eee', padding: '15px', borderRadius: '6px', background: activeOrderId === o.id ? '#e7f5ff' : '#fff' }}>
                  <strong>ID: {o.id}</strong><br />
                  <small style={{ color: '#888' }}>{new Date(o.createdAt).toLocaleString()}</small><br />
                  <div style={{ display: 'flex', gap: '5px', marginTop: '10px' }}>
                    <button onClick={() => loadOrder(o)} style={{ flex: 1, padding: '6px', cursor: 'pointer', background: '#fff', border: '1px solid #1c7ed6', color: '#1c7ed6', borderRadius: '4px' }}>Cargar</button>
                    <button onClick={() => reprintOrder(o)} style={{ padding: '6px', cursor: 'pointer', background: '#fff', border: '1px solid #868e96', borderRadius: '4px' }}>🖨️</button>
                    <button onClick={() => deleteOrder(o.id)} style={{ padding: '6px', cursor: 'pointer', background: '#fff', border: '1px solid #fa5252', color: '#fa5252', borderRadius: '4px' }}>🗑️</button>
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
        {activeOrderId && <div style={{ marginBottom: '20px', padding: '10px', background: '#fff9db', border: '1px solid #fab005', borderRadius: '6px' }} className="no-print">⚠️ Editando Orden Pendiente: <strong>{activeOrderId}</strong></div>}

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
                    <input type="number" value={item.toTransform} onChange={(e) => updateQuantity(item.unitProduct.id, e.target.value, item.isManual)} style={{ width: '60px', textAlign: 'center', border: item.toTransform > item.bulkProduct.stockMain ? '2px solid red' : '1px solid #ccc' }} />
                  </td>
                  <td style={{ padding: '12px', textAlign: 'center' }}>{fmtInv(item.toTransform * item.unitProduct.unitsPerBulto)}</td>
                  <td style={{ padding: '12px', textAlign: 'center', fontWeight: 'bold', color: '#2b8a3e' }}>{fmtInv((Number(item.unitProduct.stockMain) || 0) + (item.toTransform * item.unitProduct.unitsPerBulto))}</td>
                  <td style={{ padding: '12px', textAlign: 'center' }}>
                    <button onClick={() => removeItem(item.unitProduct.id, item.isManual)} style={{ padding: '4px 8px', background: 'none', border: '1px solid #fa5252', color: '#fa5252', borderRadius: '4px', cursor: 'pointer' }}>🗑️</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="only-print thermal-ticket">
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
              <p style={{ fontSize: '10px', marginTop: '15px' }}>{new Date().toLocaleString()}</p>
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
              <p style={{ fontSize: '10px', marginTop: '15px' }}>{new Date().toLocaleString()}</p>
              <p style={{ fontSize: '11px', fontWeight: 'bold', marginTop: '5px' }}>-- BORRADOR OPERATIVO --</p>
            </div>
          </div>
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
          body { background: #fff !important; margin: 0; padding: 0; }
          .print-area { padding: 0 !important; box-shadow: none !important; background: transparent !important; }
          @page { margin: 0; }
        }
      `}} />
    </div>
  );
};

export default InventoryTransformer;
