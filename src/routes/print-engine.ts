import express from 'express';
import payload from 'payload';
import path from 'path';

const router = express.Router();

// Mapeo de plantillas a colecciones
const TEMPLATE_MAP: Record<string, string> = {
  'invoice': 'ordenes',
  'purchase': 'compras',
  'payment': 'payments',
  'delivery_note': 'ordenes',
  'statement': 'cxp',
  'kardex': 'productos',
  'reception': 'receptions',
  'purchase_order': 'purchase-orders',
  'oc': 'purchase-orders',
  'adjustment': 'inventory-adjustments',
};

const FONT_MAP: Record<string, string> = {
  arial: 'Arial, sans-serif',
  times: '"Times New Roman", Times, serif',
  courier: '"Courier New", Courier, monospace',
  verdana: 'Verdana, Geneva, sans-serif',
  helvetica: 'Helvetica, Arial, sans-serif',
};

// GET /api/print/adjustment/:id — Comprobante de Ajuste de Inventario
router.get('/adjustment/:id', async (req: any, res) => {
  try {
    const { id } = req.params;
    const doc = await payload.findByID({
      collection: 'inventory-adjustments' as any,
      id,
      depth: 2,
    });

    if (!doc) return res.status(404).send('Ajuste no encontrado.');

    const typeLabels: Record<string, string> = {
      'increase_adjustment': 'Cargo al Inventario (+)',
      'decrease_adjustment': 'Descargo de Inventario (-)',
      'internal_consumption': 'Descargo por Consumo Interno (-)',
      'shrinkage': 'Descargo por Merma (-)',
      'initial_balance': 'Balance Inicial (+)',
    };

    const warehouseLabels: Record<string, string> = {
      'MAIN': 'Sala de Ventas (Disponible)',
      'RECEPTION': 'Recepción (Staging)',
      'SHOWROOM': 'Showroom (Exhibición)',
      'DAMAGED': 'Mermas / Dañados',
    };

    const isCharge = doc.type === 'increase_adjustment' || doc.type === 'initial_balance';
    const typeColor = isCharge ? '#0a6640' : '#c92a2a';
    const typeIcon = isCharge ? '📥' : '📤';

    const itemsHtml = (doc.items || []).map((item: any) => {
      const prodTitle = typeof item.product === 'object' ? item.product.title : 'Producto';
      const prodSku = typeof item.product === 'object' ? (item.product.sku || item.product.code || '') : '';
      const qty = Number(item.quantity) || 0;
      return `
        <tr>
          <td>${prodTitle}</td>
          <td style="color:#555; font-family: monospace;">${prodSku}</td>
          <td style="text-align:center; font-weight:900; font-size:16px; color: ${typeColor};">
            ${isCharge ? '+' : '-'}${qty}
          </td>
        </tr>`;
    }).join('');

    const now = new Date();
    const html = `
      <!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="UTF-8">
        <title>Ajuste de Inventario - ${id}</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 30px; color: #333; }
          .header-stripe { height: 6px; background: ${typeColor}; margin-bottom: 25px; border-radius: 3px; }
          h1 { margin: 0 0 5px 0; font-size: 20px; color: ${typeColor}; }
          .meta-grid { display: flex; gap: 15px; margin-bottom: 25px; }
          .meta-box { flex: 1; background: #f8f9fa; border-radius: 8px; padding: 15px; font-size: 13px; border: 1px solid #e9ecef; }
          .meta-box .label { font-size: 11px; font-weight: 700; color: #868e96; text-transform: uppercase; margin-bottom: 4px; }
          .meta-box .value { font-size: 15px; font-weight: bold; color: #212529; }
          table { width: 100%; border-collapse: collapse; }
          th { background: ${typeColor}; color: white; padding: 10px 12px; text-align: left; font-size: 12px; text-transform: uppercase; }
          td { padding: 10px 12px; border-bottom: 1px solid #f1f3f5; font-size: 13px; }
          tr:hover td { background: #f8f9fa; }
          .totals-row { background: #f8f9fa; font-weight: bold; }
          .notes-box { margin-top: 25px; padding: 15px; background: #fffbe6; border: 1px solid #ffe066; border-radius: 8px; font-size: 13px; }
          .footer { margin-top: 40px; text-align: center; font-size: 11px; color: #aaa; border-top: 1px solid #eee; padding-top: 15px; }
          .badge { display: inline-block; padding: 4px 12px; border-radius: 20px; font-size: 13px; font-weight: bold; background: ${isCharge ? '#ebfbee' : '#fff5f5'}; color: ${typeColor}; border: 1px solid ${isCharge ? '#b2f2bb' : '#ffc9c9'}; }
          @media print { .no-print { display: none !important; } body { padding: 10mm; } }
        </style>
      </head>
      <body>
        <div class="header-stripe"></div>
        <h1>${typeIcon} Comprobante de Ajuste de Inventario</h1>
        <p style="color:#666; margin: 0 0 20px 0;">Inversiones LOAN C.A. &nbsp;|&nbsp; RIF: J-30813113-0</p>

        <div class="meta-grid">
          <div class="meta-box">
            <div class="label">ID del Documento</div>
            <div class="value" style="font-size:12px; font-family:monospace;">${id}</div>
          </div>
          <div class="meta-box">
            <div class="label">Tipo de Operación</div>
            <div class="value"><span class="badge">${typeLabels[doc.type] || doc.type}</span></div>
          </div>
          <div class="meta-box">
            <div class="label">Almacén Afectado</div>
            <div class="value">${warehouseLabels[doc.warehouse] || doc.warehouse || 'Principal'}</div>
          </div>
          <div class="meta-box">
            <div class="label">Fecha de Operación</div>
            <div class="value">${new Date(doc.date || doc.createdAt).toLocaleDateString('es-VE', {day:'2-digit', month:'2-digit', year:'numeric'})}</div>
          </div>
          <div class="meta-box">
            <div class="label">Estado</div>
            <div class="value">${doc.status === 'completed' ? '✅ Aplicado' : '📝 Borrador'}</div>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th>Producto / Descripción</th>
              <th>SKU / Código</th>
              <th style="text-align:center;">Cantidad Ajustada</th>
            </tr>
          </thead>
          <tbody>
            ${itemsHtml}
          </tbody>
          <tfoot>
            <tr class="totals-row">
              <td colspan="2" style="text-align:right; font-size:13px;">Total de unidades afectadas:</td>
              <td style="text-align:center; font-size:18px; color:${typeColor};">
                <strong>${isCharge ? '+' : '-'}${Number(doc.totalItems || 0)}</strong>
              </td>
            </tr>
          </tfoot>
        </table>

        ${doc.notes ? `<div class="notes-box"><strong>📋 Observaciones / Motivo:</strong><br/><br/>${doc.notes}</div>` : ''}

        <div style="margin-top:40px; display:flex; justify-content:space-around;">
          <div style="border-top:1px solid #333; width:200px; text-align:center; padding-top:8px; font-size:12px;">Autorizado Por</div>
          <div style="border-top:1px solid #333; width:200px; text-align:center; padding-top:8px; font-size:12px;">Recibido / Verificado Por</div>
        </div>

        <div class="footer">
          Comprobante generado el ${now.toLocaleDateString('es-VE')} a las ${now.toLocaleTimeString('es-VE')}.<br/>
          Documento interno de auditoría de inventario — Inversiones LOAN C.A.
        </div>

        <div class="no-print" style="margin-top:40px; text-align:center;">
          <button onclick="window.print()" style="padding:12px 30px; background:${typeColor}; color:white; border:none; border-radius:6px; cursor:pointer; font-weight:bold; font-size:15px;">
            🖨️ Imprimir Comprobante
          </button>
        </div>
      </body>
      </html>`;

    res.send(html);
  } catch (error: any) {
    console.error('[PrintEngine/adjustment] Error:', error);
    res.status(500).send(`Error al generar el comprobante: ${error.message}`);
  }
});

router.get('/:templateName/:id', async (req: any, res) => {
  try {
    const { templateName, id } = req.params;
    const collectionName = TEMPLATE_MAP[templateName];
    console.log(`[PrintEngine] Solicitando impresión - Template: ${templateName}, Collection: ${collectionName}, ID: ${id}`);

    if (!collectionName) {
      return res.status(400).send('Tipo de plantilla no válido o no configurado');
    }

    // 1. Buscar la Plantilla Maestra (Opcional)
    const templateRes = await payload.find({
      collection: 'print-templates',
      where: { name: { equals: templateName } },
      limit: 1,
    });

    const template = (templateRes.docs[0] as any) || {};

    // 2. Buscar el Documento
    let doc;
    try {
      doc = await payload.findByID({
        collection: collectionName as any,
        id,
        depth: 2,
      });
    } catch (e: any) {
      console.error(`[PrintEngine] Error crítico al buscar documento:`, e.message);
      return res.status(404).send(`Recurso no encontrado: La colección '${collectionName}' no existe o el ID '${id}' es inválido.`);
    }

    if (!doc) {
      console.warn(`[PrintEngine] Documento no hallado en la DB: ${id}`);
      return res.status(404).send('No se pudo encontrar el comprobante solicitado en la base de datos.');
    }

    // 3. Preparar variables de diseño (Prioridad: Doc Override > DB Template > Código Default)
    const primaryColor = doc.printOptions?.primaryColor || template.primaryColor || '#0056b3';
    const secondaryColor = doc.printOptions?.secondaryColor || template.secondaryColor || '#f8f9fa';
    const fontFamily = FONT_MAP[template.fontFamily] || 'Arial, sans-serif';

    // Layout v42
    const headerLayout = template.headerLayout || 'left';
    const visibility = template.visibility || { showIssuerRIF: true, showIssuerAddress: true, showIssuerPhone: true, showTaxes: true };
    const labels = template.labels || {};
    const companyData = template.companyData || {};
    const tableColumns = template.tableColumns || ['description', 'quantity', 'price', 'total'];

    const getLabel = (key: string, defaultVal: string) => (labels && labels[key]) ? labels[key] : defaultVal;

    // Logo: Prioridad Doc Override > DB Template
    let logoUrl = '';
    const logoObj = doc.printOptions?.overrideLogo || template.logo;
    if (logoObj && typeof logoObj === 'object') {
      logoUrl = logoObj.url;
    }

    const footerText = doc.printOptions?.customFooter || (template.footerText && typeof template.footerText === 'string' ? template.footerText : null);

    // Estilos de cabecera v42
    const headerFlexMap: Record<string, string> = {
      left: 'justify-content: space-between;',
      right: 'flex-direction: row-reverse; justify-content: space-between;',
      center: 'flex-direction: column; align-items: center; text-align: center;',
      none: 'flex-direction: column; align-items: flex-end; text-align: right;'
    };

    // 4. Generar HTML Dinámico
    const html = `
      <!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="UTF-8">
        <title>${getLabel('title', templateName.toUpperCase())} - ${doc.number || doc.invoiceNumber || id}</title>
        <style>
          body { font-family: ${fontFamily}; padding: 30px; color: #333; line-height: 1.4; }
          .header-stripe { height: 8px; background: ${primaryColor}; position: absolute; top: 0; left: 0; right: 0; }
          .container { max-width: 900px; margin: auto; }
          .header { display: flex; ${headerFlexMap[headerLayout] || headerFlexMap.left} margin-bottom: 20px; }
          .logo { max-width: 180px; max-height: 80px; ${headerLayout === 'center' ? 'margin-bottom: 10px;' : ''} }
          .doc-type { }
          .doc-type h1 { margin: 0; color: ${primaryColor}; font-size: 24px; line-height: 1.1; margin-bottom: 4px; }
          .doc-type p { margin: 2px 0; font-size: 13px; }
          .info-box { display: flex; gap: 15px; margin-bottom: 15px; }
          .info-item { flex: 1; padding: 10px; background: ${secondaryColor}; border-radius: 4px; font-size: 12px; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
          th { background: ${primaryColor}; color: white; padding: 6px 8px; text-align: left; font-size: 11px; text-transform: uppercase; }
          td { padding: 4px 8px; border-bottom: 1px solid #eee; font-size: 12px; }
          .totals { margin-left: auto; width: 280px; }
          .total-row { display: flex; justify-content: space-between; padding: 3px 0; font-size: 13px; }
          .total-final { font-size: 17px; font-weight: bold; color: ${primaryColor}; border-top: 2px solid ${primaryColor}; margin-top: 5px; padding-top: 8px; }
          .footer { margin-top: 40px; text-align: center; font-size: 10px; color: #777; border-top: 1px solid #eee; padding-top: 15px; }
          .signatures { display: flex; justify-content: space-around; margin-top: 40px; font-size: 11px; }
          .sig-box { border-top: 1px solid #333; width: 180px; text-align: center; padding-top: 5px; }
          @media print {
            body { padding: 0; }
            .no-print { display: none; }
          }
          ${template.customCSS || ''}
        </style>
      </head>
      <body>
        <div class="header-stripe"></div>
        <div class="container">
          <div class="header">
            ${(headerLayout !== 'none' && logoUrl) ? `
              <div class="company-head">
                <img src="${logoUrl}" class="logo" />
              </div>
            ` : ''}
            <div class="doc-type">
              <h1>${getLabel('title', templateName === 'oc' || templateName === 'purchase_order' ? 'ORDEN DE COMPRA' : templateName.toUpperCase())}</h1>
              <p><strong>${getLabel('orderLabel', (templateName === 'oc' || templateName === 'purchase_order') ? 'Orden Nº' : 'Nº de Factura')}:</strong> ${doc.poNumber || doc.number || doc.invoiceNumber || id}</p>
              <p><strong>${getLabel('dateLabel', 'Fecha: ')}:</strong> ${new Date(doc.date || doc.createdAt).toLocaleDateString('es-VE')}</p>
            </div>
          </div>

          <div class="info-box">
            <div class="info-item">
              <strong>${companyData.name || 'INVERSIONES LOAN '}</strong><br/>
              ${visibility.showIssuerRIF ? `RIF: ${companyData.document || 'J-30813113-0'}<br/>` : ''}
              ${visibility.showIssuerAddress ? `${companyData.address || 'Calle Principal, Galpón #26'}<br/>` : ''}
              ${visibility.showIssuerPhone ? `Telf: ${companyData.phone || '+58 414-7722774'}` : ''}
            </div>
            <div class="info-item">
              <strong>${getLabel('labelReceiver', (templateName === 'purchase' || templateName === 'reception') ? 'PROVEEDOR' : 'RECEPTOR')}</strong><br/>
              ${doc.supplier?.businessName || doc.supplier?.name || doc.purchaseOrder?.supplier?.name || doc.customer?.name || 'Cliente Genérico'}<br/>
              ${(doc.supplier?.docType ? `RIF: ${doc.supplier.docType}-${doc.supplier.docNumber}` : (doc.supplier?.rif || doc.purchaseOrder?.supplier?.rif || doc.customer?.rif ? `RIF: ${doc.supplier?.rif || doc.purchaseOrder?.supplier?.rif || doc.customer?.rif}` : ''))}
              ${doc.paymentCondition ? `<br/><strong>Condición:</strong> ${doc.paymentCondition.toUpperCase()}` : ''}
            </div>
          </div>

          <table>
            <thead>
              <tr>
                ${tableColumns.includes('sku') ? '<th>Código</th>' : ''}
                ${tableColumns.includes('description') ? '<th>Descripción</th>' : ''}
                ${tableColumns.includes('quantity') ? '<th style="text-align: right;">Cant.</th>' : ''}
                ${tableColumns.includes('price') ? '<th style="text-align: right;">P. Unit</th>' : ''}
                ${tableColumns.includes('tax') ? '<th style="text-align: right;">IVA</th>' : ''}
                ${tableColumns.includes('total') ? '<th style="text-align: right;">Total</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${(doc.items || doc.products || []).map((item: any) => {
      const prod = item.product?.title || item.productName || item.title || 'Ítem';
      const sku = item.product?.sku || item.sku || '';
      const qty = item.quantityReceived || item.quantity || 1;
      const price = item.price || item.unitCost || item.estimatedCost || 0;
      const tax = item.taxAmount || 0;
      const total = (qty * price) + tax;
      const lotInfo = item.lotNumber ? `<br/><span style="font-size: 13.5px; font-weight: bold; color: #000; display: block; margin-top: 2px;">Lote: ${item.lotNumber} | Vence: ${item.expiryDate ? new Date(item.expiryDate).toLocaleDateString('es-VE') : 'N/A'}</span>` : '';

      return `
                  <tr>
                    ${tableColumns.includes('sku') ? `<td>${sku}</td>` : ''}
                    ${tableColumns.includes('description') ? `<td>${prod}${lotInfo}</td>` : ''}
                    ${tableColumns.includes('quantity') ? `<td style="text-align: right; font-weight: bold;">${qty}</td>` : ''}
                    ${tableColumns.includes('price') ? `<td style="text-align: right;">$ ${Number(price).toFixed(2)}</td>` : ''}
                    ${tableColumns.includes('tax') ? `<td style="text-align: right;">$ ${Number(tax).toFixed(2)}</td>` : ''}
                    ${tableColumns.includes('total') ? `<td style="text-align: right;">$ ${Number(total).toFixed(2)}</td>` : ''}
                  </tr>
                `;
    }).join('')}
            </tbody>
          </table>

          <div class="totals">
            <div class="total-row"><span>${getLabel('subtotalLabel', 'Subtotal')} (Bruto):</span> <span>$ ${Number(doc.subtotal || doc.subtotalAmount || doc.total || 0).toFixed(2)}</span></div>
            ${(doc.totalExento > 0 && visibility.showTaxes) ? `<div class="total-row"><span>Total Exento (0%):</span> <span>$ ${Number(doc.totalExento).toFixed(2)}</span></div>` : ''}
            ${(doc.baseImponible > 0 && visibility.showTaxes) ? `<div class="total-row"><span>Base Imponible:</span> <span>$ ${Number(doc.baseImponible).toFixed(2)}</span></div>` : ''}
            ${visibility.showTaxes ? `<div class="total-row"><span>${getLabel('taxLabel', 'IVA (16%)')}:</span> <span>$ ${Number(doc.taxTotal || doc.taxAmount || 0).toFixed(2)}</span></div>` : ''}
            <div class="total-final">
              <div class="total-row">
                <span>${getLabel('totalLabel', 'TOTAL')}:</span> 
                <span>$ ${Number(doc.totalAmount || doc.total || 0).toFixed(2)}</span>
              </div>
            </div>
          </div>

          ${visibility.showSignatureArea ? `
            <div class="signatures">
              <div class="sig-box">Entregado Por</div>
              <div class="sig-box">Recibido Conforme</div>
            </div>
          ` : ''}

          <div class="footer">
            ${footerText || 'Este documento es un comprobante de operación interna.'}
          </div>

          <div class="no-print" style="margin-top: 50px; text-align: center;">
             <button onclick="window.print()" style="padding: 12px 24px; background: ${primaryColor}; color: white; border: none; border-radius: 4px; cursor: pointer; font-weight: bold; font-family: sans-serif;">
               🖨️ Imprimir Documento
             </button>
          </div>
        </div>
      </body>
      </html>
    `;

    res.send(html);

  } catch (error: any) {
    console.error('Error en Print Engine:', error);
    res.status(500).send(`Error al generar impresión: ${error.message}`);
  }
});

export default router;
