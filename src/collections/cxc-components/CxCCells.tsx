import React from 'react';

export const CurrencyCell: React.FC<any> = ({ cellData }) => {
  if (typeof cellData !== 'number') return <span>-</span>;
  const formatted = new Intl.NumberFormat('es-VE', { style: 'currency', currency: 'VES' }).format(cellData);
  return <span>{formatted}</span>;
};

export const OrderCell: React.FC<any> = ({ rowData }) => {
  const order = rowData?.order;
  if (!order) return <span>-</span>;
  const number = typeof order === 'object' ? (order.number || order.id) : order;
  return <span>#{number}</span>;
};

export const CustomerCell: React.FC<any> = ({ rowData }) => {
  const customer = rowData?.customer;
  if (!customer) return <span>-</span>;
  const name = typeof customer === 'object' ? (customer.name || customer.email) : customer;
  return <span>{name}</span>;
};

export const VendedorCell: React.FC<any> = ({ rowData }) => {
  const vendedor = rowData?.vendedor;
  if (!vendedor) return <span>-</span>;
  const name = typeof vendedor === 'object' ? (vendedor.name || vendedor.email) : vendedor;
  return <span>{name}</span>;
};

export const StatusCell: React.FC<any> = ({ cellData }) => {
  let color = '#666';
  let label = cellData;
  if (cellData === 'open') { color = '#f59e0b'; label = 'Abierta'; }
  if (cellData === 'partial') { color = '#3b82f6'; label = 'Pago Parcial'; }
  if (cellData === 'paid') { color = '#10b981'; label = 'Pagada'; }
  if (cellData === 'cancelled') { color = '#ef4444'; label = 'Anulada'; }

  return (
    <span style={{
      backgroundColor: color,
      color: 'white',
      padding: '4px 8px',
      borderRadius: '12px',
      fontSize: '12px',
      fontWeight: 'bold',
      whiteSpace: 'nowrap'
    }}>
      {label}
    </span>
  );
};
