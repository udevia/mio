import { CollectionAfterChangeHook, CollectionConfig } from "payload/types";

const afterChangeHook: CollectionAfterChangeHook = async ({
  doc, // full document data
  req, // full express request
  operation, // name of the operation ie. 'create', 'update'
}) => {
  if (operation === "create") {
    // 1. Obtener la CxC asociada
    const cxcId = typeof doc.cxc === 'object' ? doc.cxc.id : doc.cxc;
    
    if (cxcId) {
      try {
        const cxcDoc = await req.payload.findByID({
          collection: 'cxc',
          id: cxcId,
          depth: 1, // Traer la orden anidada para acceder a sus datos si es vieja
        });

        if (cxcDoc) {
          // 2. Determinar la deuda actual en USD (Soporte para CxC viejas)
          let currentPendingUsd = Number(cxcDoc.pendingBalanceUsd);
          if (isNaN(currentPendingUsd) || cxcDoc.pendingBalanceUsd === undefined) {
             const orderDoc: any = cxcDoc.order;
             const orderExchangeRate = Number(String(orderDoc?.exchangeRate || 1).replace(',', '.')) || 1;
             currentPendingUsd = Number(cxcDoc.pendingBalance) / orderExchangeRate;
          }

          // 3. Calcular cuánto de la deuda en USD cubre este abono
          const paidAmount = Number(doc.amount) || 0;
          const exchangeRate = Number(doc.exchangeRate) || 1;
          const currency = doc.currency || 'VES';
          
          let usdCovered = 0;
          if (currency === 'USD') {
            usdCovered = paidAmount;
          } else {
            usdCovered = paidAmount / exchangeRate;
          }

          // 4. Calcular nuevo saldo en USD
          let newPendingUsd = currentPendingUsd - usdCovered;
          if (newPendingUsd < 0.01) {
            newPendingUsd = 0; // Evitar decimales residuales
          }

          // 5. Determinar nuevo estatus y saldo proyectado en Bs (con la tasa de HOY)
          let newStatus = cxcDoc.status;
          if (newPendingUsd === 0) {
            newStatus = 'paid';
          } else if (newPendingUsd < currentPendingUsd) {
            newStatus = 'partial';
          }
          
          const projectedPendingBs = newPendingUsd * exchangeRate;

          // 6. Actualizar CxC
          await req.payload.update({
            collection: 'cxc',
            id: cxcId,
            overrideAccess: true,
            data: {
              pendingBalanceUsd: newPendingUsd,
              pendingBalance: projectedPendingBs,
              status: newStatus,
            },
          });
          
          // 7. INYECTAR EL PAGO EN LA ORDEN ORIGINAL (Para cuadre de caja)
          const orderId = typeof cxcDoc.order === 'object' ? cxcDoc.order.id : cxcDoc.order;
          if (orderId) {
            const fullOrder = await req.payload.findByID({
              collection: 'ordenes',
              id: orderId,
            });

            if (fullOrder) {
              const paymentType = doc.type || 'bank';
              
              if (paymentType === 'bank') {
                const currentBankInfo = fullOrder.bankInfo || [];
                await req.payload.update({
                  collection: 'ordenes',
                  id: orderId,
                  overrideAccess: true,
                  data: {
                    bankInfo: [
                      ...currentBankInfo,
                      {
                        transaction: doc.reference,
                        transmitter: doc.transmitter || doc.bank,
                        amount: paidAmount,
                        receipt: typeof doc.receipt === 'object' ? doc.receipt?.id : doc.receipt,
                        paymentGateway: typeof doc.paymentGateway === 'object' ? doc.paymentGateway?.id : doc.paymentGateway,
                      }
                    ]
                  }
                });
              } else if (paymentType === 'cash') {
                const currentPaymentCash = fullOrder.paymentCash || [];
                await req.payload.update({
                  collection: 'ordenes',
                  id: orderId,
                  overrideAccess: true,
                  data: {
                    paymentCash: [
                      ...currentPaymentCash,
                      {
                        amount: paidAmount,
                        currency: currency,
                        paymentGateway: typeof doc.paymentGateway === 'object' ? doc.paymentGateway?.id : doc.paymentGateway,
                      }
                    ]
                  }
                });
              }
            }
          }
          
          console.log(`[CxCPayments] Abono procesado e inyectado en Orden ${orderId}. CxC ${cxcId} actualizado: Saldo restante USD $${newPendingUsd.toFixed(2)}, Status: ${newStatus}`);
        }
      } catch (err) {
        console.error('[CxCPayments] Error procesando abono:', err);
      }
    }
  }
};

const CxCPayments: CollectionConfig = {
  slug: "cxc-payments",
  admin: {
    useAsTitle: "reference",
    group: "Ventas",
    description: "Registro de Abonos y Conciliaciones a CxC",
  },
  access: {
    read: () => true, // Para reportes
    create: ({ req: { user } }) => {
      if (!user) return false;
      return user.collection === 'admins'; // Solo supervisores pueden registrar abonos
    },
    update: ({ req: { user } }) => {
      if (!user) return false;
      return user.collection === 'admins'; 
    },
    delete: ({ req: { user } }) => {
      if (!user) return false;
      return user.collection === 'admins';
    },
  },
  hooks: {
    afterChange: [afterChangeHook],
  },
  fields: [
    {
      name: "cxc",
      type: "relationship",
      relationTo: "cxc",
      required: true,
      hasMany: false,
      admin: {
        description: "Cuenta por cobrar asociada a este abono",
      },
    },
    {
      name: "type",
      type: "select",
      required: true,
      defaultValue: "bank",
      label: "Tipo de Pago",
      options: [
        { label: "Transferencia Bancaria", value: "bank" },
        { label: "Efectivo", value: "cash" },
      ]
    },
    {
      name: "amount",
      type: "number",
      required: true,
      label: "Monto del Abono",
    },
    {
      name: "currency",
      type: "select",
      required: true,
      defaultValue: "VES",
      label: "Moneda",
      options: [
        { label: "Bolívares (VES)", value: "VES" },
        { label: "Dólares (USD)", value: "USD" },
      ]
    },
    {
      name: "exchangeRate",
      type: "number",
      required: true,
      label: "Tasa de Cambio (al momento del pago)",
    },
    {
      name: "bank",
      type: "text",
      required: false,
      label: "Banco Destino (Opcional)",
    },
    {
      name: "transmitter",
      type: "text",
      required: false,
      label: "Banco Emisor",
    },
    {
      name: "reference",
      type: "text",
      required: false,
      label: "Referencia",
    },
    {
      name: "paymentGateway",
      type: "relationship",
      relationTo: "paymentsGateway",
      required: false,
      label: "Pasarela de Pago",
    },
    {
      name: "receipt",
      type: "upload",
      relationTo: "financial-docs",
      required: false,
      label: "Comprobante de Pago",
    },
    {
      name: "date",
      type: "date",
      required: true,
      defaultValue: () => new Date().toISOString(),
      label: "Fecha de Pago",
    },
  ],
};

export default CxCPayments;
