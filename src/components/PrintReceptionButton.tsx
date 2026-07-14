import React from 'react';
import { useDocumentInfo } from 'payload/components/utilities';

const PrintReceptionButton: React.FC = () => {
  const { id } = useDocumentInfo();

  if (!id) return null;

  return (
    <div style={{ marginBottom: '20px', marginTop: '10px' }}>
      <button 
        type="button"
        onClick={(e) => {
          e.preventDefault();
          window.open(`/api/print/reception/${id}`, '_blank');
        }}
        style={{ 
          width: '100%', 
          padding: '12px', 
          background: '#0a0a0a', 
          color: '#fff', 
          border: '1px solid #30363d', 
          borderRadius: '6px',
          cursor: 'pointer',
          fontWeight: 'bold',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '10px'
        }}
      >
        🖨️ Imprimir Comprobante de Recepción
      </button>
    </div>
  );
};

export default PrintReceptionButton;
