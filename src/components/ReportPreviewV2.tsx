import React, { useState, useEffect } from 'react';
import { useFormFields } from 'payload/components/forms';
import { useDocumentInfo } from 'payload/components/utilities';

const ReportPreviewV2: React.FC<any> = (props) => {
  const { id } = useDocumentInfo();
  
  // Escuchar cambios en los campos de la plantilla
  const htmlContent = useFormFields(([fields]) => fields.htmlContent?.value as string);
  const cssContent = useFormFields(([fields]) => fields.cssContent?.value as string);
  const testId = useFormFields(([fields]) => fields.testId?.value as string);
  const dataSource = useFormFields(([fields]) => fields.dataSource?.value as string);

  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [loading, setLoading] = useState(false);

  // Efecto para actualizar el preview cuando cambian los datos o el ID de prueba
  useEffect(() => {
    if (id && testId && dataSource) {
      setPreviewUrl(`/api/report-v2/preview/${id}/${testId}?t=${Date.now()}`);
    }
  }, [id, testId, dataSource, htmlContent, cssContent]);

  if (!id) return <p>Guarda la plantilla primero para ver el preview.</p>;
  if (!testId) return <p style={{ color: '#888', padding: '20px', border: '1px dashed #ccc' }}>⚠️ Ingresa un <b>ID de Documento para Pruebas</b> para ver cómo queda con datos reales.</p>;

  return (
    <div style={{ marginTop: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <h3 style={{ margin: 0 }}>Vista Previa en Vivo (Datos Reales)</h3>
        <button 
          type="button"
          onClick={() => setPreviewUrl(prev => `${prev.split('?')[0]}?t=${Date.now()}`)}
          style={{ padding: '5px 15px', cursor: 'pointer' }}
        >
          🔄 Refrescar
        </button>
      </div>
      
      <div style={{ 
        width: '100%', 
        height: '600px', 
        border: '1px solid #ddd', 
        borderRadius: '8px', 
        overflow: 'hidden',
        background: '#fff' 
      }}>
        <iframe 
          src={previewUrl} 
          style={{ width: '100%', height: '100%', border: 'none' }}
          title="Report Preview"
        />
      </div>
      <p style={{ fontSize: '12px', color: '#666', marginTop: '10px' }}>
        Nota: El preview utiliza el endpoint de desarrollo <code>/api/report-v2/preview</code>.
      </p>
    </div>
  );
};

export default ReportPreviewV2;
