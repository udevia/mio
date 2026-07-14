import React, { useState, useEffect, useCallback } from 'react';
import { useField } from 'payload/components/forms';

const CostUnlocker: React.FC<any> = (props) => {
  const { path, label, required } = props;
  const { value, setValue } = useField<number>({ path });
  const [isLocked, setIsLocked] = useState(true);

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    // Ctrl + Shift + C
    if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      setIsLocked((prev) => !prev);
    }
  }, []);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleKeyDown]);

  return (
    <div className="field-type number" style={{ marginBottom: '20px' }}>
      <label className="field-label" style={{ marginBottom: '5px', display: 'block' }}>
        {typeof label === 'string' ? label : (label?.en || 'Field')}
        {required && <span className="required">*</span>}
      </label>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <input
          type="number"
          value={value || 0}
          onChange={(e) => setValue(parseFloat(e.target.value))}
          disabled={isLocked}
          step="0.01"
          style={{
            flex: 1,
            padding: '10px',
            border: '1px solid #ddd',
            borderRadius: '4px',
            background: isLocked ? '#f5f5f5' : '#fff',
            cursor: isLocked ? 'not-allowed' : 'text',
            color: isLocked ? '#666' : '#000',
            fontWeight: isLocked ? 'normal' : 'bold'
          }}
        />
        {!isLocked && (
          <span style={{ 
            color: '#fff', 
            background: '#2b8a3e', 
            fontSize: '10px', 
            fontWeight: 'bold', 
            padding: '4px 8px', 
            borderRadius: '4px',
            animation: 'pulse 2s infinite'
          }}>
            🔓 EDITABLE
          </span>
        )}
      </div>
      <p className="field-description" style={{ marginTop: '5px', fontSize: '11px', color: '#888' }}>
        {isLocked 
          ? "🔒 Bloqueado. Solo se actualiza vía Compras." 
          : "⚠️ Modo edición forzada activo. Los cambios manuales no generarán movimientos de Kardex."}
      </p>
      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes pulse {
          0% { opacity: 1; }
          50% { opacity: 0.6; }
          100% { opacity: 1; }
        }
      `}} />
    </div>
  );
};

export default CostUnlocker;
