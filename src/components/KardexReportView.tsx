import React, { useState, useEffect } from 'react';

const KardexReportView: React.FC = () => {
  const [movements, setMovements] = useState([]);
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState({ startDate: '', endDate: '' });

  const fetchKardex = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams(filters);
      const res = await fetch(`/api/reports/kardex?${qs.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setMovements(data.movements || []);
      }
    } catch(err) {
      console.error(err);
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchKardex();
  }, []);

  return (
    <div style={{ padding: '40px', fontFamily: 'sans-serif' }}>
      <h1 style={{ marginBottom: '20px' }}>📊 Reporte de Kardex (Auditoría de Inventario)</h1>
      <div style={{ marginBottom: '20px', display: 'flex', gap: '20px', alignItems: 'center' }}>
        <div>
          <label style={{ display: 'block', fontWeight: 'bold' }}>Desde: </label>
          <input 
            type="date" 
            onChange={(e) => setFilters({...filters, startDate: e.target.value})} 
            style={{ padding: '8px', border: '1px solid #ccc', borderRadius: '4px' }}
          />
        </div>
        <div>
          <label style={{ display: 'block', fontWeight: 'bold' }}>Hasta: </label>
          <input 
            type="date" 
            onChange={(e) => setFilters({...filters, endDate: e.target.value})} 
            style={{ padding: '8px', border: '1px solid #ccc', borderRadius: '4px' }}
          />
        </div>
        <button 
          onClick={fetchKardex}
          style={{ padding: '10px 20px', background: '#000', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', marginTop: '18px' }}
        >
          Filtrar Movimientos
        </button>
      </div>

      {loading ? <p>Cargando información del Kardex...</p> : (
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '20px', fontSize: '14px', background: '#fff', boxShadow: '0 0 10px rgba(0,0,0,0.05)' }}>
          <thead>
            <tr style={{ background: '#f4f4f4', textAlign: 'left' }}>
              <th style={{ padding: '12px', border: '1px solid #ddd' }}>Fecha / Hora</th>
              <th style={{ padding: '12px', border: '1px solid #ddd' }}>Producto</th>
              <th style={{ padding: '12px', border: '1px solid #ddd' }}>Concepto</th>
              <th style={{ padding: '12px', border: '1px solid #ddd' }}>Tipo</th>
              <th style={{ padding: '12px', border: '1px solid #ddd' }}>Cant. Movida</th>
              <th style={{ padding: '12px', border: '1px solid #ddd' }}>Stock Final</th>
              <th style={{ padding: '12px', border: '1px solid #ddd' }}>Documento de Referencia</th>
            </tr>
          </thead>
          <tbody>
            {movements.map((mov: any) => (
              <tr key={mov.id}>
                <td style={{ padding: '10px', border: '1px solid #ddd' }}>{new Date(mov.createdAt).toLocaleString()}</td>
                <td style={{ padding: '10px', border: '1px solid #ddd' }}>{typeof mov.product === 'object' ? mov.product?.title : mov.product}</td>
                <td style={{ padding: '10px', border: '1px solid #ddd', textTransform: 'capitalize' }}>{mov.concept.replace('_', ' ')}</td>
                <td style={{ padding: '10px', border: '1px solid #ddd' }}>
                  <span style={{ color: mov.type === 'in' ? 'green' : 'red', fontWeight: 'bold' }}>
                    {mov.type === 'in' ? 'Entrada (+)' : 'Salida (-)'}
                  </span>
                </td>
                <td style={{ padding: '10px', border: '1px solid #ddd', fontWeight: 'bold', textAlign: 'center' }}>{mov.quantity > 0 ? `+${mov.quantity}` : mov.quantity}</td>
                <td style={{ padding: '10px', border: '1px solid #ddd', textAlign: 'center' }}>{mov.newStock}</td>
                <td style={{ padding: '10px', border: '1px solid #ddd' }}>{mov.referenceDocument || '-'}</td>
              </tr>
            ))}
            {movements.length === 0 && (
              <tr>
                <td colSpan={7} style={{ padding: '20px', textAlign: 'center' }}>No hay movimientos en el Kardex para mostrar en este rango.</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  );
};
export default KardexReportView;
