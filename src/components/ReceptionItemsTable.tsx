import React from 'react';
import { useForm } from 'payload/components/forms';

const ReceptionItemsTable: React.FC<any> = (props) => {
  // En Payload 1.x, capturamos el valor y la ruta directamente de los props del campo
  const { value: items = [], path } = props;
  const { dispatchFields } = useForm();

  // Función para actualizar los datos en tiempo real en el formulario de Payload
  const handleFieldChange = (index: number, fieldName: string, val: any) => {
    dispatchFields({
      type: 'UPDATE',
      path: `${path}.${index}.${fieldName}`,
      value: val,
    });
  };

  // Función para eliminar filas (si fuera necesario)
  const handleDeleteRow = (index: number) => {
    dispatchFields({
      type: 'REMOVE_ROW',
      path: path,
      rowIndex: index,
    });
  };

  return (
    <div style={{ width: '100%', marginTop: '10px', marginBottom: '30px' }}>
      
      {/* 🟢 ENCABEZADO DE TABLA (Enterprise Theme) */}
      <div style={{ 
        display: 'flex', 
        background: '#111', 
        color: '#fff', 
        padding: '12px 15px', 
        borderRadius: '8px 8px 0 0',
        fontSize: '11px',
        fontWeight: 'bold',
        textTransform: 'uppercase',
        letterSpacing: '0.8px',
        alignItems: 'center',
        borderLeft: '4px solid #228be6'
      }}>
        <div style={{ width: '5%', textAlign: 'center' }}>Stat</div>
        <div style={{ width: '35%' }}>Descripción del Producto</div>
        <div style={{ width: '10%', textAlign: 'center' }}>Pedido</div>
        <div style={{ width: '10%', textAlign: 'center' }}>Recibido</div>
        <div style={{ width: '20%', textAlign: 'center' }}>Nro de Lote</div>
        <div style={{ width: '15%', textAlign: 'center' }}>Vencimiento</div>
        <div style={{ width: '5%' }}></div>
      </div>

      {/* 🔴 CUERPO DE LA TABLA (FILAS DINÁMICAS) */}
      <div style={{ 
        border: '1px solid #333', 
        background: '#1a1a1a', 
        borderRadius: '0 0 8px 8px',
        minHeight: '60px'
      }}>
        {(!items || items.length === 0) ? (
          <div style={{ padding: '25px', textAlign: 'center', color: '#666', fontStyle: 'italic' }}>
            ⚠️ No hay productos listados. Usa el botón de carga superior para sincronizar con la O.C.
          </div>
        ) : (
          items.map((row: any, i: number) => (
            <div key={i} style={{ 
              display: 'flex', 
              padding: '8px 15px', 
              borderBottom: i === items.length - 1 ? 'none' : '1px solid #282828',
              alignItems: 'center',
              gap: '10px'
            }}>
              
              {/* INDICADOR DE ESTADO */}
              <div style={{ width: '5%', textAlign: 'center', fontSize: '14px' }}>🔵</div>

              {/* NOMBRE DEL PRODUCTO (CACHEADO) */}
              <div style={{ width: '35%', color: '#eee', fontSize: '13px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {row?.productName || 'Producto sin nombre'}
              </div>

              {/* CANTIDAD PEDIDA (SOLO LECTURA) */}
              <div style={{ width: '10%', textAlign: 'center' }}>
                <input 
                  type="number" 
                  readOnly 
                  value={row?.quantityExpected || 0}
                  style={{ width: '100%', background: 'transparent', border: 'none', color: '#666', textAlign: 'center', fontSize: '13px' }}
                />
              </div>

              {/* CANTIDAD RECIBIDA (EDITABLE) */}
              <div style={{ width: '10%', textAlign: 'center' }}>
                <input 
                  type="number" 
                  value={row?.quantityReceived || 0}
                  onChange={(e) => handleFieldChange(i, 'quantityReceived', e.target.value)}
                  style={{ width: '85%', background: '#222', border: '1px solid #444', borderRadius: '4px', color: '#fff', textAlign: 'center', padding: '3px', fontSize: '13px' }}
                />
              </div>

              {/* NRO DE LOTE (TEXTO) */}
              <div style={{ width: '20%', textAlign: 'center' }}>
                <input 
                  type="text" 
                  placeholder="Ej: LUT-202X"
                  value={row?.lotNumber || ''}
                  onChange={(e) => handleFieldChange(i, 'lotNumber', e.target.value)}
                  style={{ width: '90%', background: '#222', border: '1px solid #444', borderRadius: '4px', color: '#fff', padding: '3px 8px', fontSize: '12px' }}
                />
              </div>

              {/* FECHA VENCIMIENTO (DATE) */}
              <div style={{ width: '15%', textAlign: 'center' }}>
                <input 
                  type="date" 
                  value={row?.expiryDate ? (typeof row.expiryDate === 'string' ? row.expiryDate.split('T')[0] : '') : ''}
                  onChange={(e) => handleFieldChange(i, 'expiryDate', e.target.value)}
                  style={{ width: '95%', background: '#222', border: '1px solid #444', borderRadius: '4px', color: '#fff', padding: '3px', fontSize: '12px' }}
                />
              </div>

              {/* BOTÓN ELIMINAR FILA */}
              <div style={{ width: '5%', textAlign: 'center' }}>
                <button 
                  type="button" 
                  onClick={() => handleDeleteRow(i)}
                  style={{ background: 'transparent', border: 'none', color: '#ff4d4f', cursor: 'pointer', fontSize: '16px', opacity: 0.7 }}
                  title="Eliminar este lote"
                >
                  🗑️
                </button>
              </div>

            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default ReceptionItemsTable;
