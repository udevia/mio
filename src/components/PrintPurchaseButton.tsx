import React from 'react';
import { useDocumentInfo } from 'payload/components/utilities';

const PrintPurchaseButton: React.FC = () => {
  const { id } = useDocumentInfo();

  if (!id) return null;

  return (
    <div style={{ marginBottom: '20px', marginTop: '20px' }}>
      <button 
        type="button"
        onClick={(e) => {
          e.preventDefault();
          window.open(`/api/print/purchase/${id}`, '_blank');
        }}
        style={{ 
          width: '100%', 
          padding: '10px', 
          background: '#0a0a0a', 
          color: '#fff', 
          border: 'none', 
          borderRadius: '4px',
          cursor: 'pointer',
          fontWeight: 'bold'
        }}
      >
        🖨️ Imprimir Resumen de Compra
      </button>
    </div>
  );
};

export default PrintPurchaseButton;
