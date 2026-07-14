import React from 'react';
import { useDocumentInfo } from 'payload/components/utilities';

const PrintOCButton: React.FC = () => {
  const { id } = useDocumentInfo();

  if (!id) return null;

  return (
    <div style={{ marginBottom: '20px', marginTop: '20px' }}>
      <button 
        type="button"
        onClick={(e) => {
          e.preventDefault();
          window.open(`/api/print/oc/${id}`, '_blank');
        }}
        style={{ 
          width: '100%', 
          padding: '10px', 
          background: '#059669', // Verde para O.C.
          color: '#fff', 
          border: 'none', 
          borderRadius: '4px',
          cursor: 'pointer',
          fontWeight: 'bold',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px'
        }}
      >
        <span>🖨️ Imprimir Orden de Compra</span>
      </button>
    </div>
  );
};

export default PrintOCButton;
