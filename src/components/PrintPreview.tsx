import React from 'react';
import { useFormFields } from 'payload/components/forms';

const FONT_MAP: Record<string, string> = {
  arial: 'Arial, sans-serif',
  times: '"Times New Roman", Times, serif',
  courier: '"Courier New", Courier, monospace',
  verdana: 'Verdana, Geneva, sans-serif',
  helvetica: 'Helvetica, Arial, sans-serif',
};

const PrintPreview: React.FC = () => {
  // Escuchar los campos del formulario de Payload
  const primaryColor = useFormFields(([fields]) => fields.primaryColor?.value as string);
  const secondaryColor = useFormFields(([fields]) => fields.secondaryColor?.value as string);
  const logo = useFormFields(([fields]) => fields.logo?.value as string);
  const fontFamily = useFormFields(([fields]) => fields.fontFamily?.value as string);
  const name = useFormFields(([fields]) => fields.name?.value as string);
  const customCSS = useFormFields(([fields]) => fields.customCSS?.value as string);
  
  // Nuevos campos v42
  const headerLayout = useFormFields(([fields]) => fields.headerLayout?.value as string) || 'left';
  const visibility = (useFormFields(([fields]) => fields.visibility?.value) as any) || {};
  const labels = (useFormFields(([fields]) => fields.labels?.value) as any) || {};
  const tableColumns = (useFormFields(([fields]) => fields.tableColumns?.value) as string[]) || ['description', 'quantity', 'price', 'total'];

  // Helpers para etiquetas
  const getLabel = (key: string, defaultVal: string) => (labels && labels[key]) ? labels[key] : defaultVal;

  const headerStyles: Record<string, React.CSSProperties> = {
    left: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' },
    right: { display: 'flex', flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'flex-start' },
    center: { display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' },
    none: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', textAlign: 'right' }
  };

  return (
    <div style={{ 
      marginTop: '30px', 
      padding: '20px', 
      background: '#eee', 
      borderRadius: '8px',
      border: '1px solid #ddd'
    }}>
      <h3 style={{ marginTop: 0 }}>Vista Previa Estática (Maqueta)</h3>
      <p style={{ fontSize: '12px', color: '#666' }}>Así se verá la estructura base de tus documentos:</p>
      
      <div id="print-mockup-paper" style={{ 
        background: '#fff', 
        width: '100%', 
        minHeight: '400px', 
        padding: '30px',
        boxShadow: '0 4px 10px rgba(0,0,0,0.1)',
        fontFamily: FONT_MAP[fontFamily] || 'Arial, sans-serif',
        borderTop: `10px solid ${primaryColor || '#0056b3'}`
      }}>
        {/* Cabecera Dinámica */}
        <div style={{ ...headerStyles[headerLayout], marginBottom: '30px' }}>
          {headerLayout !== 'none' && (
            <div>
              <div style={{ 
                width: '120px', 
                height: '60px', 
                background: '#f0f0f0', 
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center',
                fontSize: '10px',
                border: '1px dashed #ccc',
                marginBottom: headerLayout === 'center' ? '15px' : '0'
              }}>
                {logo ? '📸 Logo Cargado' : 'LOGOTIPO'}
              </div>
            </div>
          )}
          <div style={{ textAlign: headerLayout === 'center' ? 'center' : (headerLayout === 'right' ? 'left' : 'right') }}>
            <h2 style={{ margin: 0, color: primaryColor || '#0056b3' }}>
              {getLabel('title', (name ? name.toUpperCase() : 'DOCUMENTO'))}
            </h2>
            <p style={{ margin: '5px 0', fontSize: '14px' }}>{getLabel('orderLabel', '#')} 000-001234</p>
            <p style={{ margin: '5px 0', fontSize: '12px' }}>{getLabel('dateLabel', 'Fecha')}: 28/03/2026</p>
          </div>
        </div>

        {/* Info Mock con Visibilidad */}
        <div style={{ display: 'flex', gap: '20px', marginBottom: '20px', fontSize: '12px' }}>
          <div style={{ flex: 1, padding: '10px', background: secondaryColor || '#f8f9fa' }}>
            <strong>EMISOR:</strong><br/>
            Loan Mayorista S.A.<br/>
            {visibility.showIssuerRIF && <span>RIF: J-00000000-0<br/></span>}
            {visibility.showIssuerAddress && <span>Calle Principal, Galpón #0<br/></span>}
            {visibility.showIssuerPhone && <span>Telf: +58 412-0000000</span>}
          </div>
          <div style={{ flex: 1, padding: '10px', background: secondaryColor || '#f8f9fa' }}>
            <strong>RECEPTOR:</strong><br/>
            Nombre del Tercero...<br/>
            Documento: V-00.000.000
          </div>
        </div>

        {/* Tabla Mock Dinámica */}
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
          <thead>
            <tr style={{ background: primaryColor || '#0056b3', color: '#fff' }}>
              {tableColumns.includes('sku') && <th style={{ padding: '8px', textAlign: 'left' }}>SKU</th>}
              {tableColumns.includes('description') && <th style={{ padding: '8px', textAlign: 'left' }}>Descripción</th>}
              {tableColumns.includes('quantity') && <th style={{ padding: '8px', textAlign: 'right' }}>Cant</th>}
              {tableColumns.includes('price') && <th style={{ padding: '8px', textAlign: 'right' }}>P. Unit</th>}
              {tableColumns.includes('tax') && <th style={{ padding: '8px', textAlign: 'right' }}>IVA</th>}
              {tableColumns.includes('total') && <th style={{ padding: '8px', textAlign: 'right' }}>Total</th>}
            </tr>
          </thead>
          <tbody>
            <tr style={{ borderBottom: '1px solid #eee' }}>
              {tableColumns.includes('sku') && <td style={{ padding: '8px' }}>P001</td>}
              {tableColumns.includes('description') && <td style={{ padding: '8px' }}>Producto de Ejemplo A</td>}
              {tableColumns.includes('quantity') && <td style={{ padding: '8px', textAlign: 'right' }}>10</td>}
              {tableColumns.includes('price') && <td style={{ padding: '8px', textAlign: 'right' }}>$ 10.00</td>}
              {tableColumns.includes('tax') && <td style={{ padding: '8px', textAlign: 'right' }}>$ 1.60</td>}
              {tableColumns.includes('total') && <td style={{ padding: '8px', textAlign: 'right' }}>$ 116.00</td>}
            </tr>
          </tbody>
        </table>

        {/* Totales Mock con Diccionario */}
        <div style={{ textAlign: 'right', marginTop: '20px' }}>
          <p style={{ margin: '5px 0' }}>{getLabel('subtotalLabel', 'Subtotal')}: $ 100.00</p>
          {visibility.showTaxes && <p style={{ margin: '5px 0' }}>{getLabel('taxLabel', 'IVA (16%)')}: $ 16.00</p>}
          <h3 style={{ margin: '10px 0', color: primaryColor || '#0056b3' }}>
            {getLabel('totalLabel', 'TOTAL')}: $ 116.00
          </h3>
        </div>

        {/* Área de Firmas Condicional */}
        {visibility.showSignatureArea && (
          <div style={{ display: 'flex', justifyContent: 'space-around', marginTop: '50px', fontSize: '10px' }}>
             <div style={{ borderTop: '1px solid #000', width: '150px', textAlign: 'center', paddingTop: '5px' }}>Entregado Por</div>
             <div style={{ borderTop: '1px solid #000', width: '150px', textAlign: 'center', paddingTop: '5px' }}>Recibido Conforme</div>
          </div>
        )}

        {/* Pie de Página Mock */}
        <div style={{ 
          marginTop: '40px', 
          paddingTop: '10px', 
          borderTop: '1px solid #eee', 
          fontSize: '10px', 
          color: '#888',
          textAlign: 'center'
        }}>
          Este es un ejemplo de cómo aparecerá tu pie de página personalizado.
        </div>
      </div>
      
      {customCSS && (
        <style dangerouslySetInnerHTML={{ __html: customCSS }} />
      )}
    </div>
  );
};

export default PrintPreview;
