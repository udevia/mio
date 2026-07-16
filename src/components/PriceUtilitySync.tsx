import React, { useCallback } from 'react';
import { useField, useForm } from 'payload/components/forms';

const round2 = (num: number) => Math.round(num * 100) / 100;

const PriceUtilitySync: React.FC<any> = (props) => {
  const { path, label, required } = props;

  // Obtenemos el valor actual de este campo
  const { value, setValue } = useField<number>({ path });

  // Obtenemos acceso al formulario para leer campos hermanos en la misma fila del array
  const { dispatchFields, fields } = useForm();

  // Extraer el índice y base del path (ej: "items.0")
  const pathParts = path.split('.');
  const basePath = pathParts.slice(0, pathParts.length - 1).join('.');
  const fieldName = pathParts[pathParts.length - 1];

  // Campos hermanos
  const unitCostPath = `${basePath}.unitCost`;
  const siblingPath = fieldName === 'newPrice' ? `${basePath}.newProfitMargin` : `${basePath}.newPrice`;

  const unitCost = fields[unitCostPath]?.value as number || 0;

  const handleChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    const numVal = parseFloat(val);
    setValue(numVal);

    if (unitCost <= 0 || isNaN(numVal)) return;

    if (fieldName === 'newPrice') {
      // Si cambió el precio, calculamos la utilidad: ((Precio / Costo) - 1) * 100
      const newUtility = round2(((numVal / unitCost) - 1) * 100);
      dispatchFields({
        type: 'UPDATE',
        path: siblingPath,
        value: newUtility,
      });
    } else {
      // Si cambió la utilidad, calculamos el precio: Costo * (1 + Utilidad / 100)
      const newPrice = round2(unitCost * (1 + (numVal / 100)));
      dispatchFields({
        type: 'UPDATE',
        path: siblingPath,
        value: newPrice,
      });
    }
  }, [unitCost, fieldName, setValue, dispatchFields, siblingPath]);

  // Validación visual (No bloquea el save, eso lo hace el backend, pero ayuda al usuario)
  const isInvalid = fieldName === 'newPrice' && value > 0 && value < unitCost;

  return (
    <div className="field-type number" style={{ marginBottom: '10px' }}>
      <label className="field-label">
        {typeof label === 'string' ? label : (label?.en || 'Field')}
        {required && <span className="required">*</span>}
      </label>
      <div className="input-wrapper">
        <input
          type="number"
          value={value || ''}
          onChange={handleChange}
          step="0.01"
          style={{
            width: '100%',
            padding: '10px',
            border: isInvalid ? '1px solid #ff4d4f' : '1px solid #ddd',
            borderRadius: '4px',
            fontSize: '14px'
          }}
        />
      </div>
      {isInvalid && (
        <small style={{ color: '#ff4d4f', display: 'block', marginTop: '4px', fontSize: '12px' }}>
          ⚠️ El precio no puede ser menor al costo ($ {unitCost})
        </small>
      )}
    </div>
  );
};

export default PriceUtilitySync;
