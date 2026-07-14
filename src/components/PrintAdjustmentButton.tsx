import React from 'react';
import { useDocumentInfo } from 'payload/components/utilities';

const PrintAdjustmentButton: React.FC = () => {
  const { id } = useDocumentInfo();

  if (!id) return null;

  return (
    <div style={{ marginBottom: '20px', marginTop: '10px' }}>
      <button 
        type="button"
        onClick={(e) => {
          e.preventDefault();
          window.open(`/api/print/adjustment/${id}`, '_blank');
        }}
        style={{ 
          width: '100%', 
          padding: '12px', 
          background: '#1e3a5f', 
          color: '#fff', 
          border: '1px solid #2d5a8e', 
          borderRadius: '6px',
          cursor: 'pointer',
          fontWeight: 'bold',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '10px'
        }}
      >
        🖨️ Imprimir Comprobante de Ajuste
      </button>
    </div>
  );
};

export default PrintAdjustmentButton;
