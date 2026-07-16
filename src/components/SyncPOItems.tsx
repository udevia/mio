import React, { useState, useRef } from 'react';
import { useForm, useField } from 'payload/components/forms';

const SyncPOItems: React.FC = () => {
  const { fields, dispatchFields } = useForm();
  const { value: currentItems } = useField<any[]>({ path: 'items' });
  const [loading, setLoading] = useState(false);
  const lastSyncedPoId = useRef<string | null>(null);

  const poField = fields['purchaseOrder'];
  const poId = poField?.value as string | null;

  const handleSync = async () => {
    if (!poId) {
      window.alert("⚠️ Por favor, selecciona una Orden de Compra.");
      return;
    }

    setLoading(true);

    try {
      // Cargamos con depth=1 para traernos el NOMBRE del producto directamente y poder mostrarlo en el grid
      const res = await fetch(`/api/purchase-orders/${poId}?depth=1`);
      const poData = await res.json();

      if (!poData || !poData.items || poData.items.length === 0) {
        window.alert("⚠️ La O.C. seleccionada no tiene productos.");
        setLoading(false);
        return;
      }

      window.alert(`✓ Se han encontrado ${poData.items.length} productos. Configurando Grid...`);

      // 1. LIMPIAR FILAS ACTUALES
      if (Array.isArray(currentItems)) {
         currentItems.forEach(() => {
            dispatchFields({ type: 'REMOVE_ROW', path: 'items', rowIndex: 0 });
         });
      }

      // 2. INYECTAR NUEVAS FILAS (Grid compatible con cache de nombre)
      poData.items.forEach((item: any, i: number) => {
          const prodId = typeof item.product === 'object' ? item.product.id : item.product;
          const prodName = typeof item.product === 'object' ? item.product.name : 'Cargando...';

          dispatchFields({
              type: 'ADD_ROW',
              path: 'items',
              rowIndex: i,
              subFieldState: {
                product: { value: prodId, initialValue: prodId, valid: true },
                productName: { value: prodName, initialValue: prodName, valid: true },
                quantityExpected: { value: Number(item.quantity) || 0, initialValue: Number(item.quantity) || 0, valid: true },
                quantityReceived: { value: Number(item.quantity) || 0, initialValue: Number(item.quantity) || 0, valid: true },
                lotNumber: { value: '', initialValue: '', valid: true },
                expiryDate: { value: null, initialValue: null, valid: true },
              }
          });
      });

      lastSyncedPoId.current = poId;
    } catch (error: any) {
      console.error('Error Crítico:', error);
      window.alert(`❌ ERROR: ${error.message}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ marginBottom: '20px', padding: '15px', border: '2px solid #228be6', borderRadius: '10px', background: '#fff' }}>
        <button
            type="button"
            disabled={loading}
            onClick={handleSync}
            style={{ width: '100%', padding: '12px', background: loading ? '#ccc' : '#228be6', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}
        >
            {loading ? 'Cargando Grid...' : '📥 HACER CLIC PARA CARGAR GRID PROFESIONAL'}
        </button>
    </div>
  );
};

export default SyncPOItems;
