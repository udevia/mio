import React, { useState, useEffect } from 'react';
import { useConfig } from 'payload/components/utilities';

const LotRegularizer: React.FC = () => {
  const [searchTerm, setSearchTerm] = useState('');
  const [products, setProducts] = useState([]);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [lots, setLots] = useState([]);
  const [loading, setLoading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [message, setMessage] = useState({ text: '', type: '' });
  
  // Modal for Splitting
  const [showSplitModal, setShowSplitModal] = useState(false);
  const [splitData, setSplitData] = useState({
    sourceLotId: '',
    sourceLotNumber: '',
    newLotNumber: '',
    newExpiryDate: '',
    quantity: 0
  });

  const searchProducts = async () => {
    if (!searchTerm) return;
    setLoading(true);
    setProducts([]);
    try {
      const res = await fetch(`/api/productos?where[or][0][title][contains]=${searchTerm}&where[or][1][sku][contains]=${searchTerm}&limit=10`);
      if (res.ok) {
        const data = await res.json();
        setProducts(data.docs || []);
      }
    } catch (err) {
      console.error(err);
    }
    setLoading(false);
  };

  const loadLots = async (productId) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/lot-management/product/${productId}`);
      if (res.ok) {
        const data = await res.json();
        setLots(data.lots || []);
      }
    } catch (err) {
      setMessage({ text: 'Error al cargar lotes', type: 'error' });
    }
    setLoading(false);
  };

  const selectProduct = (product) => {
    setSelectedProduct(product);
    setProducts([]);
    setSearchTerm(product.title);
    loadLots(product.id);
  };

  const handleUpdateLot = async (lotId, lotNumber, expiryDate) => {
    try {
      const res = await fetch('/api/lot-management/update-lot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lotId, lotNumber, expiryDate })
      });
      if (res.ok) {
        setMessage({ text: 'Lote actualizado con éxito', type: 'success' });
        loadLots(selectedProduct.id);
      }
    } catch (err) {
      setMessage({ text: 'Error al actualizar lote', type: 'error' });
    }
  };

  const handleSplit = async () => {
    if (splitData.quantity <= 0) return alert('Cantidad inválida');
    setProcessing(true);
    try {
      const res = await fetch('/api/lot-management/split-lot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceLotId: splitData.sourceLotId,
          newLotNumber: splitData.newLotNumber,
          newExpiryDate: splitData.newExpiryDate,
          quantity: splitData.quantity
        })
      });
      if (res.ok) {
        setMessage({ text: 'Lote fraccionado correctamente', type: 'success' });
        setShowSplitModal(false);
        loadLots(selectedProduct.id);
      } else {
        const data = await res.json();
        alert(data.error || 'Error al fraccionar');
      }
    } catch (err) {
      alert('Error de conexión');
    }
    setProcessing(false);
  };

  return (
    <div style={{ padding: '30px', background: '#f4f7f6', minHeight: '100vh', fontFamily: 'Inter, sans-serif' }}>
      <header style={{ marginBottom: '30px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 style={{ margin: 0, color: '#1a202c', fontSize: '24px' }}>📦 Regularizador de Lotes (FEFO Sync)</h1>
          <p style={{ color: '#718096', marginTop: '4px' }}>Auditoría y fraccionamiento de existencias por fecha de vencimiento.</p>
        </div>
      </header>

      {/* Selector de Producto */}
      <div style={{ background: '#fff', padding: '20px', borderRadius: '12px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1)', marginBottom: '24px' }}>
        <div style={{ display: 'flex', gap: '12px' }}>
          <input 
            type="text" 
            placeholder="Buscar por SKU o Nombre..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && searchProducts()}
            style={{ flex: 1, padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '15px' }}
          />
          <button onClick={searchProducts} style={{ padding: '0 24px', background: '#2d3748', color: '#fff', border: 'none', borderRadius: '8px', fontWeight: '600', cursor: 'pointer' }}>
            {loading ? '...' : 'Buscar'}
          </button>
        </div>
        
        {products.length > 0 && (
          <div style={{ marginTop: '12px', border: '1px solid #edf2f7', borderRadius: '8px', overflow: 'hidden' }}>
            {products.map(p => (
              <div key={p.id} onClick={() => selectProduct(p)} style={{ padding: '12px', cursor: 'pointer', borderBottom: '1px solid #edf2f7', background: '#fff' }}>
                <span style={{ fontWeight: '600' }}>{p.title}</span> <span style={{ color: '#718096', fontSize: '13px' }}>- SKU: {p.sku}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {message.text && (
        <div style={{ marginBottom: '20px', padding: '12px', borderRadius: '8px', background: message.type === 'success' ? '#c6f6d5' : '#fed7d7', color: message.type === 'success' ? '#22543d' : '#822727', fontWeight: '500' }}>
          {message.text}
        </div>
      )}

      {selectedProduct && (
        <div style={{ background: '#fff', padding: '24px', borderRadius: '12px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1)' }}>
          <h2 style={{ fontSize: '18px', marginBottom: '20px', color: '#2d3748' }}>
            Lotes actuales: <span style={{ color: '#4a5568', fontWeight: '400' }}>{selectedProduct.title}</span>
          </h2>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '2px solid #edf2f7', color: '#a0aec0', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  <th style={{ padding: '12px' }}>Número de Lote</th>
                  <th style={{ padding: '12px' }}>Vencimiento</th>
                  <th style={{ padding: '12px' }}>Almacén</th>
                  <th style={{ padding: '12px', textAlign: 'center' }}>Cantidad</th>
                  <th style={{ padding: '12px', textAlign: 'right' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {lots.map(lot => (
                  <tr key={lot.id} style={{ borderBottom: '1px solid #edf2f7' }}>
                    <td style={{ padding: '12px' }}>
                      <input 
                        defaultValue={lot.lotNumber} 
                        onBlur={(e) => handleUpdateLot(lot.id, e.target.value, lot.expiryDate)}
                        style={{ border: 'none', background: 'transparent', fontWeight: '600', color: '#2d3748' }}
                      />
                    </td>
                    <td style={{ padding: '12px' }}>
                      <input 
                        type="date"
                        defaultValue={lot.expiryDate ? new Date(lot.expiryDate).toISOString().split('T')[0] : ''}
                        onBlur={(e) => handleUpdateLot(lot.id, lot.lotNumber, e.target.value)}
                        style={{ border: 'none', background: 'transparent', fontSize: '14px', color: '#4a5568' }}
                      />
                    </td>
                    <td style={{ padding: '12px' }}>
                      <span style={{ fontSize: '12px', background: '#edf2f7', padding: '2px 8px', borderRadius: '4px', color: '#4a5568' }}>{lot.warehouse}</span>
                    </td>
                    <td style={{ padding: '12px', textAlign: 'center', fontWeight: '700', color: lot.quantity <= 0 ? '#e53e3e' : '#2f855a' }}>
                      {lot.quantity}
                    </td>
                    <td style={{ padding: '12px', textAlign: 'right' }}>
                      <button 
                        onClick={() => {
                          setSplitData({ ...splitData, sourceLotId: lot.id, sourceLotNumber: lot.lotNumber });
                          setShowSplitModal(true);
                        }}
                        style={{ background: '#3182ce', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '4px', fontSize: '12px', fontWeight: '600', cursor: 'pointer' }}
                      >
                        Fraccionar (Split)
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal de Fraccionamiento */}
      {showSplitModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, width: '100%', height: '100%', background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#fff', padding: '30px', borderRadius: '16px', width: '450px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }}>
            <h3 style={{ marginTop: 0, marginBottom: '20px' }}>Fraccionar Lote: {splitData.sourceLotNumber}</h3>
            
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '13px', marginBottom: '6px', color: '#4a5568' }}>Cantidad a separar:</label>
              <input 
                type="number" 
                onChange={(e) => setSplitData({ ...splitData, quantity: Number(e.target.value) })}
                style={{ width: '100%', padding: '10px', borderRadius: '6px', border: '1px solid #e2e8f0' }}
              />
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '13px', marginBottom: '6px', color: '#4a5568' }}>Nuevo Número de Lote:</label>
              <input 
                type="text" 
                onChange={(e) => setSplitData({ ...splitData, newLotNumber: e.target.value })}
                style={{ width: '100%', padding: '10px', borderRadius: '6px', border: '1px solid #e2e8f0' }}
              />
            </div>

            <div style={{ marginBottom: '24px' }}>
              <label style={{ display: 'block', fontSize: '13px', marginBottom: '6px', color: '#4a5568' }}>Nueva Fecha de Vencimiento:</label>
              <input 
                type="date" 
                onChange={(e) => setSplitData({ ...splitData, newExpiryDate: e.target.value })}
                style={{ width: '100%', padding: '10px', borderRadius: '6px', border: '1px solid #e2e8f0' }}
              />
            </div>

            <div style={{ display: 'flex', gap: '12px' }}>
              <button 
                onClick={handleSplit} 
                disabled={processing}
                style={{ flex: 1, padding: '12px', background: '#2d3748', color: '#fff', border: 'none', borderRadius: '8px', fontWeight: '600', cursor: 'pointer' }}
              >
                {processing ? 'Procesando...' : 'Confirmar Fraccionamiento'}
              </button>
              <button 
                onClick={() => setShowSplitModal(false)}
                style={{ padding: '12px', background: '#edf2f7', color: '#4a5568', border: 'none', borderRadius: '8px', fontWeight: '600', cursor: 'pointer' }}
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default LotRegularizer;
