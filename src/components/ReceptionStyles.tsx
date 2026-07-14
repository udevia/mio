import React from 'react';

const ReceptionStyles: React.FC = () => {
  return (
    <style dangerouslySetInnerHTML={{ __html: `
      /* Estilos para el Grid Profesional de Recepción - Forced Light Mode */
      
      /* 1. Ocultar el encabezado de "Lote XX" de cada fila del array */
      .array-field__row-header {
        display: none !important;
      }

      /* 2. Quitar el recuadro gigante de cada fila */
      .array-field__row {
        border: none !important;
        margin-bottom: 0 !important;
        padding: 8px 0 !important;
        border-bottom: 1px solid #f1f5f9 !important;
        width: 100% !important;
      }

      /* 3. Forzar que los campos dentro de la fila sean horizontales */
      .array-field__row .field-type.row {
        display: flex !important;
        flex-direction: row !important;
        align-items: center !important;
      }

      /* 4. Quitar etiquetas duplicadas dentro de la fila */
      .array-field__row label {
        display: none !important;
      }

      /* 5. Ajustar márgenes */
      .array-field__row .field-type {
        margin-bottom: 0 !important;
      }

      /* 7. Hover effect for rows */
      .array-field__row:hover {
        background: #f8fafc !important;
      }

      /* 8. Estilo especial para campos de entrada (EDITABLES) */
      .array-field__row .field-type:nth-child(4n) input,
      .array-field__row .field-type:nth-child(5n) input {
        background: #ffffff !important;
        border: 1px solid #3b82f6 !important;
        font-weight: bold;
        color: #1e293b !important;
      }

      /* 9. Estilo para el texto de solo lectura */
      .array-field__row .field-type[class*="readOnly"] input {
        border-color: transparent !important;
        background: transparent !important;
        color: #64748b !important;
        pointer-events: none;
      }

      /* 10. Alinear números a la derecha */
      .array-field__row .field-type[class*="number"] input {
        text-align: right !important;
      }

      /* 11. Reducir padding de celdas */
      .array-field__row .field-type {
        padding: 0 4px !important;
      }

      /* 12. Estilo de calendario compacto */
      .array-field__row .datepicker input {
        padding: 4px 6px !important;
        background: #ffffff !important;
        border: 1px solid #cbd5e1 !important;
      }
    `}} />
  );
};

export default ReceptionStyles;
