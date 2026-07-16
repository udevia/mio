import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useConfig } from 'payload/components/utilities';
import './ReceptionTool.css';

const ReceptionTool: React.FC = () => {
  const [purchaseOrders, setPurchaseOrders] = useState<any[]>([]);
  const [selectedPOToImport, setSelectedPOToImport] = useState<string>('');
  const [poDataList, setPoDataList] = useState<any[]>([]); // To track multiple POs data
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastReceptionId, setLastReceptionId] = useState<string | null>(null);
  
  const [invoiceData, setInvoiceData] = useState({
    invoiceNumber: '',
    controlNumber: '',
    invoiceDate: '',
    paymentExpiryDate: ''
  });

  // Scanner state
  const scanBuffer = useRef<string>('');
  const lastScanTime = useRef<number>(0);
  
  const fetchPurchaseOrders = async () => {
    try {
      const res = await fetch('/api/purchase-orders?limit=100&sort=-createdAt&where[status][not_in]=completed,cancelled');
      const data = await res.json();
      setPurchaseOrders(data.docs || []);
    } catch (err) {
      console.error('Error fetching POs:', err);
    }
  };

  const handleSelectPOToImport = async (id: string) => {
    if (!id) return;
    if (items.some(it => it.sourcePurchaseOrder === id)) {
       alert('Esta Orden de Compra ya está cargada en la recepción actual.');
       return;
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/purchase-orders/${id}?depth=1`);
      const data = await res.json();
      
      setPoDataList(prev => [...prev, data]);
      
      const gridItems = (data.items || [])
        .filter((it: any) => {
           const pend = it.pendingQuantity !== undefined ? Number(it.pendingQuantity) : Number(it.quantity);
           return pend > 0;
        })
        .map((it: any) => {
          const pend = it.pendingQuantity !== undefined ? Number(it.pendingQuantity) : Number(it.quantity);
          return {
            id: it.id,
            sourcePurchaseOrder: data.id,
            poNumber: data.poNumber,
            productId: typeof it.product === 'object' ? it.product.id : it.product,
            productName: typeof it.product === 'object' ? it.product.title : 'Desc. No encontrada',
            sku: typeof it.product === 'object' ? it.product.sku : 'N/A',
            barcode: typeof it.product === 'object' ? it.product.code : '',
            quantityExpected: pend,
            quantityReceived: 0,
            priceExpected: Number(it.estimatedCost) || 0,
            priceInvoice: Number(it.estimatedCost) || 0,
            lotNumber: '',
            expiryDate: '',
            scanned: false
          };
        });
      
      if (gridItems.length === 0) {
        alert('Esta Orden de Compra ya no tiene productos pendientes para recibir.');
      } else {
        setItems(prev => [...prev, ...gridItems]);
      }
      setSelectedPOToImport(''); // Resetea el dropdown siempre al terminar
    } catch (err) {
      console.error('Error loading PO data:', err);
    } finally {
      setLoading(false);
    }
  };

  const updateItem = (index: number, field: string, value: any) => {
    if (field === 'quantityReceived') {
      const itemToUpdate = items[index];
      const otherLots = items.filter((it, idx) => it.productId === itemToUpdate.productId && idx !== index);
      const currentLotsTotal = otherLots.reduce((acc, it) => acc + (Number(it.quantityReceived) || 0), 0);
      const newTotal = currentLotsTotal + (Number(value) || 0);

      if (newTotal > itemToUpdate.quantityExpected) {
        alert(`❌ Error de Cantidad: El total recibido de "${itemToUpdate.productName}" (${newTotal}) superaría lo pedido en la O.C. (${itemToUpdate.quantityExpected}). \n\nPor favor, solicita al departamento de compras modificar la O.C. para poder recibir este excedente.`);
        return; // Detiene la actualización
      }
    }

    setItems(prev => {
      const newItems = [...prev];
      newItems[index] = { ...newItems[index], [field]: value };
      return newItems;
    });
  };

  const addLot = (index: number) => {
    const item = items[index];
    const newLot = {
      ...item,
      quantityReceived: 0,
      lotNumber: '',
      expiryDate: '',
      scanned: false,
      isExtraLot: true
    };
    
    const newItems = [...items];
    newItems.splice(index + 1, 0, newLot);
    setItems(newItems);
  };

  const handleScan = useCallback((code: string) => {
    setItems(prev => {
        const index = prev.findIndex(it => (it.barcode === code || it.sku === code) && it.quantityReceived < it.quantityExpected);
        const fallbackIndex = prev.findIndex(it => (it.barcode === code || it.sku === code));
        const targetIndex = index !== -1 ? index : fallbackIndex;

        if (targetIndex === -1) {
            alert(`⚠️ Producto con código ${code} no encontrado en esta O.C.`);
            return prev;
        }

        const item = prev[targetIndex];
        const totalNow = prev.filter(it => it.productId === item.productId).reduce((acc, it) => acc + (Number(it.quantityReceived) || 0), 0);

        if (totalNow >= item.quantityExpected) {
            alert(`⛔ Límite de O.C. Alcanzado: No puedes recibir más unidades de "${item.productName}" porque superaría lo pedido (${item.quantityExpected}). \n\nInstrucción: Solicita al depto. de compras una rectificación de la Orden de Compra para aceptar este excedente.`);
            return prev;
        }

        const newItems = [...prev];
        newItems[targetIndex] = { ...item, quantityReceived: item.quantityReceived + 1, scanned: true };
        return newItems;
    });
  }, []);

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
      const currentTime = Date.now();
      if (currentTime - lastScanTime.current > 100) scanBuffer.current = '';
      if (e.key === 'Enter') {
        if (scanBuffer.current.length > 2) { handleScan(scanBuffer.current); scanBuffer.current = ''; }
      } else if (e.key.length === 1) { scanBuffer.current += e.key; }
      lastScanTime.current = currentTime;
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [handleScan]);

  const handleProcess = async () => {
    const totalReceived = items.reduce((acc, it) => acc + (Number(it.quantityReceived) || 0), 0);
    if (totalReceived === 0) { alert("No hay ítems registrados para recibir."); return; }
    if (!invoiceData.invoiceNumber) { alert("⚠️ Por favor ingresa el Número de Factura."); return; }

    if (!window.confirm(`¿Confirmar recepción de ${totalReceived} unidades?`)) return;

    setSaving(true);
    try {
      const parentPOs = Array.from(new Set(items.filter(it => it.quantityReceived > 0).map(it => it.sourcePurchaseOrder)));
      
      const receptionBody = {
        receptionNumber: `REC-${Date.now().toString().slice(-6)}`,
        date: new Date().toISOString(),
        purchaseOrder: parentPOs, // <-- hasMany field array
        status: 'completed',
        ...invoiceData,
        items: items.filter(it => it.quantityReceived > 0).map(it => ({
          sourcePurchaseOrder: it.sourcePurchaseOrder,
          product: it.productId,
          productName: it.productName,
          quantityExpected: it.quantityExpected, // Ojo, ahora se refiere al Pending
          quantityReceived: it.quantityReceived,
          price: it.priceInvoice,
          lotNumber: it.lotNumber,
          expiryDate: it.expiryDate
        }))
      };

      const receptionRes = await fetch('/api/receptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(receptionBody)
      });

      if (receptionRes.ok) {
        const result = await receptionRes.json();
        const newId = result.doc ? result.doc.id : result.id;
        setLastReceptionId(newId); 

        alert("✅ Recepción Procesada con Éxito. Las Órdenes de Compra vinculadas se descontaron.");
        
        // DISPARAR IMPRESION AUTOMATICA
        window.open(`/api/print/reception/${newId}`, '_blank');
        
        fetchPurchaseOrders();
      } else {
        const errorData = await receptionRes.json();
        const msg = errorData.errors ? errorData.errors.map((e: any) => e.message).join(', ') : (errorData.message || 'Error desconocido');
        alert(`❌ Error del Servidor: ${msg}`);
      }
    } catch (err) { 
        alert("Error crítico de red o conexión."); 
    } finally { 
        setSaving(false); 
    }
  };

  useEffect(() => { fetchPurchaseOrders(); }, []);

  const totalExpected = items.reduce((acc, it) => acc + (Number(it.quantityExpected) || 0), 0);
  const totalReceived = items.reduce((acc, it) => acc + it.quantityReceived, 0);
  const progressPercent = totalExpected > 0 ? (totalReceived / totalExpected) * 100 : 0;

  return (
    <div className="reception-tool-container">
      <header className="reception-header">
        <div className="header-left">
          <h1>📦 Recepción Total LOAN</h1>
          <p className="subtitle">Módulo integrado de almacén y auditoría fiscal.</p>
        </div>
        <div className="scanner-status">
          <span className="status-dot"></span>
          <span>Scanner Activo</span>
        </div>
      </header>

      <section className="top-dashboard">
        <div className="top-controls-grid">
            <div className="control-group">
                <label>Importar desde O.C.</label>
                <select 
                   style={{ width: '100%' }}
                   value={selectedPOToImport} 
                   onChange={(e) => handleSelectPOToImport(e.target.value)}
                >
                    <option value="">-- Toca aquí para Anexar Orden --</option>
                    {purchaseOrders.map(po => (
                        <option key={po.id} value={po.id}>{po.poNumber} - {po.supplier?.name || 'N/A'}</option>
                    ))}
                </select>
            </div>

            <div className="control-group">
                <label>Nro Factura</label>
                <input type="text" value={invoiceData.invoiceNumber} onChange={(e) => setInvoiceData({...invoiceData, invoiceNumber: e.target.value})} />
            </div>

            <div className="control-group">
                <label>Emisión Factura</label>
                <input type="date" value={invoiceData.invoiceDate} onChange={(e) => setInvoiceData({...invoiceData, invoiceDate: e.target.value})} />
            </div>

            <div className="btn-area" style={{ display: 'flex', gap: '10px' }}>
                {lastReceptionId && (
                    <button 
                      className="btn-print"
                      onClick={() => window.open(`/api/print/reception/${lastReceptionId}`, '_blank')}
                      style={{ background: '#3b82f6', color: 'white', border: 'none', padding: '12px 20px', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer', boxShadow: '0 2px 4px rgba(59, 130, 246, 0.2)' }}
                    >
                      🖨️ IMPRIMIR COMPROBANTE
                    </button>
                )}
                <button 
                  className="btn-process-main" 
                  disabled={saving || items.length === 0 || totalReceived === 0 || lastReceptionId !== null}
                  onClick={handleProcess}
                >
                  {saving ? 'Cerrando...' : 'FINALIZAR RECEPCION MÚLTIPLE'}
                </button>
            </div>
        </div>
      </section>

      {loading ? (
        <div className="no-data">Sincronizando Órdenes de Compra...</div>
      ) : items.length > 0 ? (
        <div className="table-wrapper">
          <table className="reception-table">
            <thead>
              <tr>
                <th>Producto</th>
                <th style={{ width: '60px', textAlign: 'center' }}>Pedido</th>
                <th style={{ width: '80px', textAlign: 'center' }}>Recibido</th>
                <th style={{ width: '100px', textAlign: 'right' }}>Costo O.C.</th>
                <th style={{ width: '100px', textAlign: 'right' }}>Costo Fact.</th>
                <th>Lote / Vence</th>
                <th style={{ width: '80px' }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, index) => (
                <tr key={`${item.productId}-${item.sourcePurchaseOrder}-${index}`} className={item.priceInvoice !== item.priceExpected ? 'row-price-diff' : ''}>
                  <td>
                    <div className="prod-info" style={{ paddingLeft: item.isExtraLot ? '15px' : '0' }}>
                      <span className="prod-name">{item.isExtraLot ? `↳ Lote Adic.` : item.productName} <span style={{ fontSize: '0.75rem', backgroundColor: '#e2e8f0', color: '#475569', padding: '2px 5px', borderRadius: '4px', marginLeft: '5px' }}>{item.poNumber || ''}</span></span>
                      <span className="prod-sku">{item.sku}</span>
                    </div>
                  </td>
                  <td style={{ textAlign: 'center', color: '#64748b', fontWeight: 'bold' }}>{item.isExtraLot ? '-' : item.quantityExpected}</td>
                  <td style={{ textAlign: 'center' }}>
                    <input type="number" className="qty-input-pro" value={item.quantityReceived} onChange={(e) => updateItem(index, 'quantityReceived', Number(e.target.value))} />
                  </td>
                  <td style={{ textAlign: 'right', color: '#64748b', fontWeight: 'bold' }}>${item.priceExpected}</td>
                  <td style={{ textAlign: 'right' }}>
                    <input type="number" className="price-input" value={item.priceInvoice} onChange={(e) => updateItem(index, 'priceInvoice', Number(e.target.value))} />
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '5px' }}>
                        <input type="text" className="lot-input-mini" placeholder="Lote" value={item.lotNumber} onChange={(e) => updateItem(index, 'lotNumber', e.target.value)} />
                        <input type="date" className="date-input-mini" value={item.expiryDate} onChange={(e) => updateItem(index, 'expiryDate', e.target.value)} />
                    </div>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    {!item.isExtraLot && <button className="btn-add-lot-mini" onClick={() => addLot(index)}>+</button>}
                    {item.scanned && <span style={{ color: '#3fb950', marginLeft: '5px' }}>✓</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="no-data">Importa al menos una Orden de Compra para iniciar la recepción conjunta.</div>
      )}

      <div className="summary-footer">
          <div className="footer-progress">
             <div className="progress-label">Cumplimiento: <strong>{Math.round(progressPercent)}%</strong></div>
             <div className="progress-track"><div className="progress-fill" style={{ width: `${progressPercent}%` }}></div></div>
          </div>
          <div className="footer-stats">
              <span>Items: {totalReceived} / {totalExpected}</span>
          </div>
      </div>
    </div>
  );
};

export default ReceptionTool;
