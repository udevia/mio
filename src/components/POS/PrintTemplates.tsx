import React from "react";

export const formatMoney = (value: number): string =>
  new Intl.NumberFormat("es-VE", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);

export const parseNumber = (value: any): number => {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const parsed = parseFloat(value);
    return isFinite(parsed) ? parsed : 0;
  }
  return 0;
};

export const getClientName = (order: any): string =>
  order?.invoice?.name || order?.user?.name || "Cliente";

export const getClientDocument = (order: any): string => {
  if (order?.invoice?.dni) {
    return `${order.invoice.dniType || "V"}-${order.invoice.dni}`;
  }
  return "N/D";
};

export const getOrderTotal = (order: any): number => {
  const fromTotal = parseNumber(order?.total);
  if (fromTotal > 0) return fromTotal;

  if (!Array.isArray(order?.products)) return 0;
  return order.products.reduce((acc: number, item: any) => {
    const qty = parseNumber(item?.quantity);
    const price = parseNumber(item?.price);
    return acc + qty * price;
  }, 0);
};

export const getItemLabel = (item: any): string => {
  const product = item?.product;
  if (Array.isArray(product) && product.length > 0) {
    const first = product[0];
    if (typeof first === "object" && first?.title) return first.title;
    return String(first || "Producto");
  }
  if (typeof product === "object" && product?.title) return product.title;
  if (typeof product === "string") return product;
  return "Producto";
};

export const buildInvoice80mm = (order: any): string => {
  const items = (order.products || [])
    .map((item: any) => {
      const name = getItemLabel(item);
      const qty = parseNumber(item.quantity);
      const price = parseNumber(item.price);
      const subtotal = qty * price;
      return `<tr>
        <td>${name}</td>
        <td class="num">${qty}</td>
        <td class="num">${formatMoney(subtotal)}</td>
      </tr>`;
    })
    .join("");

  const total = getOrderTotal(order);
  const payment = order?.paymentMethod || "No especificado";

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Factura ${order.number || 'Draft'}</title>
    <style>
      @page { size: 80mm auto; margin: 3mm; }
      body { width: 74mm; margin: 0 auto; font-family: monospace; color: #000; font-size: 12px; }
      .center { text-align: center; }
      .sep { border-top: 1px dashed #000; margin: 6px 0; }
      .small { font-size: 11px; }
      table { width: 100%; border-collapse: collapse; }
      th, td { padding: 2px 0; vertical-align: top; }
      th { text-align: left; font-weight: 700; }
      .num { text-align: right; white-space: nowrap; }
      .total { font-size: 14px; font-weight: 700; }
    </style>
  </head>
  <body>
    <div class="center">
      <div><strong>FACTURA</strong></div>
      <div>Orden ${order.number || 'Borrador'}</div>
      <div class="small">${new Date(order.createdAt || Date.now()).toLocaleString("es-VE")}</div>
    </div>
    <div class="sep"></div>
    <div>Cliente: ${getClientName(order)}</div>
    <div>Documento: ${getClientDocument(order)}</div>
    <div>Pago: ${payment}</div>
    <div class="sep"></div>
    <table>
      <thead>
        <tr>
          <th>Item</th>
          <th class="num">Cant</th>
          <th class="num">Subt</th>
        </tr>
      </thead>
      <tbody>
        ${items}
      </tbody>
    </table>
    <div class="sep"></div>
    <div class="num total">TOTAL: ${formatMoney(total)}</div>
    <div class="sep"></div>
    <div class="center small">Gracias por su compra</div>
  </body>
</html>`;
};

export const buildComanda = (order: any): string => {
  let totalItems = 0;
  let totalWeight = 0;
  const items = (order.products || [])
    .map((item: any) => {
      const name = getItemLabel(item);
      const qty = parseNumber(item.quantity);
      totalItems += qty;

      const product = item?.product;
      let prodObj: any = null;
      if (Array.isArray(product) && product.length > 0) {
        prodObj = product[0];
      } else if (typeof product === 'object' && product) {
        prodObj = product;
      }
      const weight = prodObj ? (Number(prodObj.weight) || 0) : 0;
      totalWeight += weight * qty;

      return `<div class="item"><span class="qty">${qty}x</span><span>${name}</span></div>`;
    })
    .join("");

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Comanda ${order.number || 'Draft'}</title>
    <style>
      @page { size: 80mm auto; margin: 3mm; }
      body { width: 74mm; margin: 0 auto; font-family: monospace; color: #000; font-size: 13px; }
      .center { text-align: center; }
      .sep { border-top: 1px dashed #000; margin: 6px 0; }
      .item { display: flex; gap: 8px; margin-bottom: 4px; }
      .qty { min-width: 28px; font-weight: 700; }
    </style>
  </head>
  <body>
    <div class="center">
      <div><strong>COMANDA</strong></div>
      <div>Orden ${order.number || 'Borrador'}</div>
      <div>${new Date(order.createdAt || Date.now()).toLocaleString("es-VE")}</div>
    </div>
    <div class="sep"></div>
    <div><strong>Cliente:</strong> ${getClientName(order)}</div>
    <div class="sep"></div>
    ${items}
    <div class="sep"></div>
    <div style="display: flex; justify-content: space-between;">
      <span><strong>Total de Artículos:</strong></span>
      <span><strong>${totalItems}</strong></span>
    </div>
    <div style="display: flex; justify-content: space-between;">
      <span><strong>Peso Total:</strong></span>
      <span><strong>${totalWeight.toFixed(2)} kg</strong></span>
    </div>
    <div class="sep"></div>
    <div><strong>Notas:</strong></div>
    <div>${order?.notes || "Sin notas"}</div>
  </body>
</html>`;
};
