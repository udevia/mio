import express from 'express';
import payload from 'payload';
import Handlebars from 'handlebars';

const router = express.Router();

// Helper para redondear en plantillas
Handlebars.registerHelper('round', function (value, decimals) {
  if (isNaN(value)) return value;
  return Number(value).toFixed(decimals || 2);
});

Handlebars.registerHelper('date', function (value) {
  if (!value) return '';
  return new Date(value).toLocaleDateString('es-VE');
});

Handlebars.registerHelper('json', function (context) {
  return JSON.stringify(context, null, 2);
});

// GET /api/report-v2/preview/:templateId/:docId
router.get('/preview/:templateId/:docId', async (req, res) => {
  try {
    const { templateId, docId } = req.params;
    console.log(`[ReportEngineV2] Preview solicitado - Template: ${templateId}, Doc: ${docId}`);

    // 1. Obtener la plantilla
    const template = await payload.findByID({
      collection: 'report-templates' as any,
      id: templateId,
    });

    if (!template) {
      console.warn(`[ReportEngineV2] Plantilla ${templateId} no encontrada`);
      return res.status(404).send('Plantilla no encontrada');
    }

    console.log(`[ReportEngineV2] Plantilla hallada: ${template.name}, Data Source: ${template.dataSource}`);

    // 2. Obtener el documento de la colección configurada
    const doc = await payload.findByID({
      collection: (template as any).dataSource as any,
      id: docId,
      depth: 2,
    });

    if (!doc) {
      console.warn(`[ReportEngineV2] Documento ${docId} no encontrado en ${template.dataSource}`);
      return res.status(404).send('Documento de prueba no encontrado');
    }

    console.log(`[ReportEngineV2] Documento hallado: ${doc.number || doc.id}`);

    // 3. Renderizar con Handlebars
    const hbTemplate = Handlebars.compile((template as any).htmlContent || '');
    const htmlBody = hbTemplate({ doc, now: new Date() });

    // 4. Envolver en estructura HTML con CSS
    const fullHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <style>
          body { font-family: sans-serif; margin: 0; padding: 20px; color: #333; }
          ${(template as any).cssContent || ''}
          @media print {
            .no-print { display: none; }
          }
        </style>
      </head>
      <body>
        ${htmlBody}
        <div class="no-print" style="margin-top: 50px; border-top: 1px solid #ccc; padding-top: 20px; text-align: center;">
          <button onclick="window.print()" style="padding: 10px 20px; cursor: pointer;">🖨️ Imprimir Preview</button>
        </div>
      </body>
      </html>
    `;

    res.send(fullHtml);
  } catch (err: any) {
    console.error('[ReportEngineV2] Error:', err);
    res.status(500).send(`Error de renderizado: ${err.message}`);
  }
});

export default router;
