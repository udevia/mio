import React from 'react';

const ItemsHeader: React.FC = () => {
  return (
    <div style={{ 
      display: 'flex', 
      flexDirection: 'row', 
      width: '100%', 
      background: '#222', 
      color: '#fff', 
      padding: '10px 15px', 
      borderRadius: '8px 8px 0 0',
      fontSize: '11px',
      fontWeight: 'bold',
      textTransform: 'uppercase',
      letterSpacing: '0.8px',
      marginTop: '25px',
      alignItems: 'center',
      borderLeft: '5px solid #228be6'
    }}>
      <div style={{ width: '40%' }}>Producto / Descripción</div>
      <div style={{ width: '10%', textAlign: 'right', paddingRight: '15px' }}>Pedido</div>
      <div style={{ width: '10%', textAlign: 'right', paddingRight: '15px' }}>Recibido</div>
      <div style={{ width: '20%', paddingLeft: '20px' }}>Número de Lote</div>
      <div style={{ width: '20%', paddingLeft: '10px' }}>Vencimiento</div>
    </div>
  );
};

export default ItemsHeader;
