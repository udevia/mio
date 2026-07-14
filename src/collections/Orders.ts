import payload from "payload";
import {
  CollectionAfterChangeHook,
  CollectionBeforeChangeHook,
  CollectionBeforeDeleteHook,
  CollectionAfterReadHook,
  CollectionConfig,
} from "payload/types";
import { NewOrden } from "../graphics/emails/new-orden";
import { NewOrderForAdmin } from "../graphics/emails/new-order-admin";
import { kommoIntegration } from "../services/kommo/kommo-integration";

// Utilidades de redondeo para evitar ruido visual
const round2 = (val: any) => {
  const num = typeof val === 'string' ? parseFloat(val) : val;
  if (num === null || num === undefined || isNaN(num)) return val;
  return Math.round(num * 100) / 100;
};

const round4 = (val: any) => {
  const num = typeof val === 'string' ? parseFloat(val) : val;
  if (num === null || num === undefined || isNaN(num)) return val;
  return Math.round(num * 10000) / 10000;
};

const round2Str = (val: any) => {
  const num = typeof val === 'string' ? parseFloat(val) : val;
  if (num === null || num === undefined || isNaN(num)) return val;
  return String(Math.round(num * 100) / 100);
};

const round4Str = (val: any) => {
  const num = typeof val === 'string' ? parseFloat(val) : val;
  if (num === null || num === undefined || isNaN(num)) return val;
  return String(Math.round(num * 10000) / 10000);
};

// Hook para generar número de orden secuencial y crear direcciones/invoices temporales para guests
const beforeChangeHook: CollectionBeforeChangeHook = async ({
  data,
  operation,
  req,
}) => {
  if (operation === "create") {
    // 0. VALIDACIÓN DE IDEMPOTENCIA (Fase 65) - Prevenir duplicados por ráfaga
    try {
      const orderTotal = Number(data.total) || 0;
      const sixtySecondsAgo = new Date(Date.now() - 60000);
      const currentUser = req.user?.id;
      const currentDni = typeof data.invoice === 'object' ? data.invoice?.dni : null;

      // Solo validar si hay un total significativo
      if (orderTotal > 0) {
        const query: any = {
          and: [
            { createdAt: { greater_than_equal: sixtySecondsAgo.toISOString() } },
            { total: { equals: orderTotal } }
          ]
        };

        const existingOrders = await req.payload.find({
          collection: 'ordenes',
          where: query,
          limit: 5,
          depth: 1, // Necesitamos ver el invoice para comparar DNI
        });

        for (const oldOrder of existingOrders.docs) {
          // A. Comparar por Usuario
          const oldUserId = typeof oldOrder.user === 'object' ? (oldOrder.user as any)?.id : oldOrder.user;
          if (currentUser && oldUserId === currentUser) {
            console.warn(`[Orders] BLOQUEO DE IDEMPOTENCIA: Orden duplicada detectada para usuario ${currentUser} ($${orderTotal})`);
            throw new Error('Ya se ha registrado una orden idéntica en el último minuto. Si no ves tu confirmación, revisa tu historial de pedidos antes de intentar de nuevo.');
          }

          // B. Comparar por DNI (Invoice)
          const oldDni = typeof (oldOrder.invoice as any) === 'object' ? (oldOrder.invoice as any)?.dni : null;
          if (currentDni && oldDni === currentDni) {
            console.warn(`[Orders] BLOQUEO DE IDEMPOTENCIA: Orden duplicada detectada para DNI ${currentDni} ($${orderTotal})`);
            throw new Error('Ya existe una orden con este monto para el mismo documento de identidad en el último minuto.');
          }
        }
      }
    } catch (err: any) {
      if (err.message.includes('Ya se ha registrado') || err.message.includes('Ya existe una orden')) {
        throw err; // Re-lanzar nuestro error de validación
      }
      console.error('[Orders] Error en validación de idempotencia:', err);
      // No bloqueamos la orden si hay un error técnico en la validación
    }

    // -------------------------------------------------------------------------
    // H-06b-01: Generación de Número Atómica (Concurrency-safe)
    // En lugar de hacer read -> calculate -> write (lo cual causa colisiones)
    // delegamos el incremento atómico al motor de MongoDB.
    // -------------------------------------------------------------------------
    try {
      const ordenesModel = (req.payload as any).collections['ordenes'].Model;
      
      if (ordenesModel && ordenesModel.db) {
        const countersCollection = ordenesModel.db.collection('counters');
        
        // 1. Verificar si es la primera vez que se usa el contador atómico
        const currentCounter = await countersCollection.findOne({ _id: 'ordenes_number' });
        
        if (!currentCounter) {
          // Inicializar leyendo la última orden para no pisar el histórico
          const lastOrder = await req.payload.find({
            collection: "ordenes",
            sort: "-createdAt",
            limit: 1,
          });

          let startNumber = 0;
          if (lastOrder.docs.length > 0) {
            const match = lastOrder.docs[0].number?.match(/ORD-(\d+)/);
            if (match) startNumber = parseInt(match[1], 10);
          }

          // Inicializar (upsert seguro)
          await countersCollection.updateOne(
            { _id: 'ordenes_number' },
            { $setOnInsert: { seq: startNumber } },
            { upsert: true }
          );
        }

        // 2. Incrementar atómicamente y obtener el nuevo valor
        const counterDoc = await countersCollection.findOneAndUpdate(
          { _id: 'ordenes_number' },
          { $inc: { seq: 1 } },
          { returnDocument: 'after' }
        );
        
        const nextNumber = counterDoc.value ? counterDoc.value.seq : (counterDoc?.seq || 1);
        data.number = `ORD-${nextNumber.toString().padStart(5, "0")}`;
      } else {
        // Fallback extremadamente inusual si no hay acceso a MongoDB native
        data.number = `ORD-${Date.now().toString().slice(-5)}`;
      }
    } catch (err) {
      console.error('[Orders] Error generando número atómico:', err);
      // Fallback seguro en caso de fallo de red en el contador
      data.number = `ORD-ERR-${Date.now().toString().slice(-4)}`;
    }
    // -------------------------------------------------------------------------

    // Detectar si el creador es un vendedor
    const isVendedor = req?.user && req.user.collection === 'vendedores';
    const isUser = req?.user && req.user.collection === 'users';

    // Si el creador es vendedor o usuario, guardar referencia (formato polimórfico)
    // Nota: admins no se guardan en createdBy porque no está en relationTo
    if (isVendedor) {
      data.createdBy = {
        relationTo: 'vendedores',
        value: req.user.id,
      };
      console.log(`[Orders] Orden creada por vendedor: ${req.user.email}`);
    } else if (isUser) {
      data.createdBy = {
        relationTo: 'users',
        value: req.user.id,
      };
      console.log(`[Orders] Orden creada por usuario: ${req.user.email}`);
    }

    // Si se proporciona un ID de vendedor, asociarlo directamente
    if (data.vendedorId && typeof data.vendedorId === 'string') {
      try {
        // Verificar que el vendedor existe
        const vendedor = await req.payload.findByID({
          collection: "vendedores",
          id: data.vendedorId,
        });

        if (vendedor) {
          // Si no hay createdBy o el usuario actual no es vendedor, asociar el vendedor seleccionado
          if (!data.createdBy || !isVendedor) {
            data.createdBy = {
              relationTo: 'vendedores',
              value: vendedor.id,
            };
            console.log(`[Orders] Vendedor asociado por ID: ${vendedor.id} (${vendedor.email})`);
          }
        }
      } catch (error) {
        console.error(`[Orders] Error al buscar vendedor por ID:`, error);
        // Si falla por ID, intentar por código como fallback
        if (data.vendedorCodigo && typeof data.vendedorCodigo === 'string') {
          try {
            const vendedorByCodigo = await req.payload.find({
              collection: "vendedores",
              where: {
                codigo: {
                  equals: data.vendedorCodigo,
                },
              },
              limit: 1,
            });

            if (vendedorByCodigo.docs.length > 0) {
              const vendedor = vendedorByCodigo.docs[0];
              if (!data.createdBy || !isVendedor) {
                data.createdBy = {
                  relationTo: 'vendedores',
                  value: vendedor.id,
                };
                console.log(`[Orders] Vendedor asociado por código (fallback): ${data.vendedorCodigo} (${vendedor.email})`);
              }
            }
          } catch (codigoError) {
            console.error(`[Orders] Error al buscar vendedor por código:`, codigoError);
          }
        }
      }
    } else if (data.vendedorCodigo && typeof data.vendedorCodigo === 'string') {
      // Fallback: Si solo se proporciona código, buscar por código
      try {
        const vendedorByCodigo = await req.payload.find({
          collection: "vendedores",
          where: {
            codigo: {
              equals: data.vendedorCodigo,
            },
          },
          limit: 1,
        });

        if (vendedorByCodigo.docs.length > 0) {
          const vendedor = vendedorByCodigo.docs[0];
          if (!data.createdBy || !isVendedor) {
            data.createdBy = {
              relationTo: 'vendedores',
              value: vendedor.id,
            };
            console.log(`[Orders] Vendedor asociado por código: ${data.vendedorCodigo} (${vendedor.email})`);
          }
        } else {
          console.log(`[Orders] No se encontró vendedor con código: ${data.vendedorCodigo}`);
        }
      } catch (error) {
        console.error(`[Orders] Error al buscar vendedor por código:`, error);
      }
    }

    // Capturar la tasa de cambio actual para el histórico
    try {
      const activeExchange = await req.payload.find({
        collection: 'exchange',
        where: {
          is_active: {
            equals: true,
          },
        },
        limit: 1,
      });

      if (activeExchange.docs.length > 0) {
        const rateObj = activeExchange.docs[0];
        
        // Tasa Oficial
        const rateObjStr = typeof rateObj.price === 'string' ? rateObj.price.replace(',', '.') : rateObj.price;
        const rateValue = parseFloat(rateObjStr as string);
        if (!isNaN(rateValue)) {
          data.exchangeRate = rateValue;
          console.log(`[Orders] Tasa de cambio capturada: ${rateValue}`);
        }

        // Tasa Especial
        const specialRateStr = typeof rateObj.specialPrice === 'string' ? rateObj.specialPrice.replace(',', '.') : rateObj.specialPrice;
        if (specialRateStr) {
          const specialRateValue = parseFloat(specialRateStr as string);
          if (!isNaN(specialRateValue)) {
            data.specialExchangeRate = specialRateValue;
            console.log(`[Orders] Tasa especial capturada: ${specialRateValue}`);
          }
        }
      }
    } catch (error) {
      console.error(`[Orders] Error al capturar tasa de cambio histórico:`, error);
    }

    // Si no hay usuario (compra como invitado o vendedor creando para cliente), buscar o crear usuario automáticamente
    if (!data.user && data.invoice && typeof data.invoice === 'object' && data.invoice.dni) {
      try {
        let existingUser = null;
        const invoiceEmail = data.invoice.email;
        const invoiceDni = data.invoice.dni;

        // 1. Buscar usuario por email
        if (invoiceEmail) {
          const usersByEmail = await req.payload.find({
            collection: "users",
            where: {
              email: {
                equals: invoiceEmail,
              },
            },
            limit: 1,
          });
          if (usersByEmail.docs.length > 0) {
            existingUser = usersByEmail.docs[0];
            console.log(`[Orders] Usuario encontrado por email: ${invoiceEmail}`);
          }
        }

        // 2. Si no se encontró por email, buscar por DNI en invoices
        if (!existingUser && invoiceDni) {
          const invoicesByDni = await req.payload.find({
            collection: "invoices",
            where: {
              dni: {
                equals: invoiceDni,
              },
            },
            limit: 1,
          });
          if (invoicesByDni.docs.length > 0 && invoicesByDni.docs[0].user) {
            // Si el invoice tiene un usuario asociado, obtenerlo
            const userId = typeof invoicesByDni.docs[0].user === 'object'
              ? invoicesByDni.docs[0].user.id
              : invoicesByDni.docs[0].user;

            const userDoc = await req.payload.findByID({
              collection: "users",
              id: userId,
            });
            if (userDoc) {
              existingUser = userDoc;
              console.log(`[Orders] Usuario encontrado por DNI: ${invoiceDni}`);
            }
          }
        }

        // 3. Si existe usuario, asignarlo a la orden
        if (existingUser) {
          data.user = existingUser.id;
          console.log(`[Orders] Usuario asignado a la orden: ${existingUser.email}`);
        } else {
          // 4. Si no existe, crear nuevo usuario
          // Email como username, DNI como contraseña
          if (invoiceEmail && invoiceDni) {
            try {
              const newUser = await req.payload.create({
                collection: "users",
                data: {
                  email: invoiceEmail,
                  password: invoiceDni, // DNI como contraseña
                  name: data.invoice.name || data.address?.name || "Cliente",
                  phone: data.invoice.phone || data.address?.phone || "",
                },
              });
              data.user = newUser.id;
              console.log(`[Orders] Nuevo usuario creado: ${invoiceEmail} (DNI: ${invoiceDni})`);
            } catch (userError: any) {
              // Si el email ya existe (error de duplicado), intentar buscar de nuevo
              if (userError.message && userError.message.includes('duplicate') && invoiceEmail) {
                const retryUser = await req.payload.find({
                  collection: "users",
                  where: {
                    email: {
                      equals: invoiceEmail,
                    },
                  },
                  limit: 1,
                });
                if (retryUser.docs.length > 0) {
                  data.user = retryUser.docs[0].id;
                  console.log(`[Orders] Usuario encontrado después de error de duplicado: ${invoiceEmail}`);
                } else {
                  throw userError;
                }
              } else {
                throw userError;
              }
            }
          }
        }

        // 5. Crear o actualizar invoice asociado al usuario
        if (data.user && data.invoice && typeof data.invoice === 'object') {
          // Buscar si ya existe un invoice con este DNI para este usuario
          const existingInvoice = await req.payload.find({
            collection: "invoices",
            where: {
              and: [
                { dni: { equals: data.invoice.dni } },
                { user: { equals: data.user } },
              ],
            },
            limit: 1,
          });

          if (existingInvoice.docs.length > 0) {
            // Actualizar invoice existente
            data.invoice = existingInvoice.docs[0].id;
            console.log(`[Orders] Invoice existente actualizado: ${data.invoice}`);
          } else {
            // Crear nuevo invoice
            const newInvoice = await req.payload.create({
              collection: "invoices",
              data: {
                name: data.invoice.name || "Cliente",
                dni: data.invoice.dni,
                dniType: data.invoice.dniType || "V",
                email: data.invoice.email,
                phone: data.invoice.phone,
                user: data.user,
                is_active: true,
              },
            });
            data.invoice = newInvoice.id;
            console.log(`[Orders] Nuevo invoice creado para usuario: ${data.user}`);
          }
        }

        // 6. Crear o actualizar address asociado al usuario
        if (data.user && data.address && typeof data.address === 'object' && data.address.address) {
          // Buscar si ya existe una dirección para este usuario
          const existingAddress = await req.payload.find({
            collection: "addresses",
            where: {
              and: [
                { address: { equals: data.address.address } },
                { usedByUsers: { equals: data.user } },
              ],
            },
            limit: 1,
          });

          if (existingAddress.docs.length > 0) {
            // Usar dirección existente
            data.address = existingAddress.docs[0].id;
            console.log(`[Orders] Dirección existente usada: ${data.address}`);
          } else {
            // Crear nueva dirección
            const newAddress = await req.payload.create({
              collection: "addresses",
              data: {
                name: data.address.name || "Dirección principal",
                address: data.address.address,
                usedByUsers: data.user,
                is_active: true,
              },
            });
            data.address = newAddress.id;
            console.log(`[Orders] Nueva dirección creada para usuario: ${data.user}`);
          }
        }
      } catch (error) {
        console.error("Error en proceso de auto-login/creación de usuario:", error);
        // No lanzar error, permitir que continúe sin usuario si falla
        // Esto permite que el checkout funcione incluso si hay problemas con la creación de usuario
      }
    }
    // 7. Lógica de Retención de Impuestos (Servidor)
    // Asegurar que si el usuario es agente de retención, se aplique el 75% del IVA
    if (data.user) {
      try {
        const orderUser = await req.payload.findByID({
          collection: "users",
          id: typeof data.user === 'object' ? data.user.id : data.user,
        });

        if (orderUser?.isTaxWithholdingAgent) {
          const taxAmount = Number(data.tax || 0);
          if (taxAmount > 0) {
            data.withholdingAmount = taxAmount * 0.75;
            console.log(`[Orders] Retención del 75% aplicada automáticamente en servidor: ${data.withholdingAmount}`);
          }
        }
      } catch (error) {
        console.error(`[Orders] Error al calcular retención en servidor:`, error);
      }
    }

    // 8. Lógica de Re-validación de Cupones (Seguridad)
    if (data.couponCode) {
      try {
        console.log(`[Orders] Re-validando cupón: ${data.couponCode}`);
        const couponResult = await req.payload.find({
          collection: "cupones",
          where: { code: { equals: data.couponCode.toUpperCase().trim() } },
          limit: 1,
        });

        if (couponResult.docs.length > 0) {
          const coupon = couponResult.docs[0] as any;
          const cartSubtotal = Number(data.total) || 0; // Nota: en este punto data.total ya puede incluir shipping/tax
          // Sin embargo, para la validación de servidor solemos confiar en lo enviado o recalcularlo si es posible.
          // Por simplicidad y seguridad, usaremos el total enviado pero validaremos condiciones básicas.

          if (coupon.isActive && (!coupon.expiresAt || new Date(coupon.expiresAt) > new Date())) {
            let discountAmount = 0;

            if (coupon.type === "percentage") {
              discountAmount = (cartSubtotal * coupon.value) / 100;
            } else if (coupon.type === "fixed") {
              discountAmount = Math.min(coupon.value, cartSubtotal);
            } else if (coupon.type === "referral") {
              const userDiscountPct = coupon.referralConfig?.userDiscountPercentage || 0;
              discountAmount = (cartSubtotal * userDiscountPct) / 100;
            } else if (coupon.type === "progressive") {
              const levels = (coupon.progressiveConfig || []).sort((a: any, b: any) => b.minSubtotal - a.minSubtotal);
              const activeLevel = levels.find((l: any) => cartSubtotal >= l.minSubtotal);
              if (activeLevel) discountAmount = (cartSubtotal * activeLevel.discountPercentage) / 100;
            }

            // Aplicar el descuento recalculado al total de la orden
            data.discountAmount = Math.round(discountAmount * 100) / 100;
            // No restamos aquí el total porque el frontend ya envió el total restado, 
            // solo validamos que el monto guardado sea el correcto.
            console.log(`[Orders] Cupón validado. Descuento aplicado: $${data.discountAmount}`);
          } else {
            console.warn(`[Orders] Intento de usar cupón inválido o expirado: ${data.couponCode}`);
            data.couponCode = null;
            data.discountAmount = 0;
          }
        }
      } catch (error) {
        console.error(`[Orders] Error re-validando cupón:`, error);
      }
    }
    // 9. Capturar IP del cliente
    const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || req.ip;
    if (ip) {
      data.ip = typeof ip === 'string' ? ip.split(',')[0].trim() : ip;
      console.log(`[Orders] IP del cliente capturada: ${data.ip}`);
    }

    // 10. BARRERA DE CHECKOUT (Fase 23): Validación Estricta de Stock, Precios, Estatus y Costos
    if (data.products && Array.isArray(data.products)) {
      console.log(`[Orders] Validando disponibilidad para ${data.products.length} productos...`);
      for (const item of data.products) {
        const productRef = Array.isArray(item.product) ? item.product[0] : item.product;
        const productId = typeof productRef === 'object' ? productRef?.id || productRef?._id : productRef;
        if (!productId) continue;

        const prod = await req.payload.findByID({
          collection: 'productos',
          id: productId,
          depth: 0
        });

        if (prod) {
          const solicitado = round4(Number(item.quantity) || 0);
          const disponible = round4(Number(prod.stockMain) || 0); // Validar contra Sala de Ventas
          const precioActual = round2(Number(prod.price) || 0);
          const precioCarrito = round2(Number(item.price) || 0);
          const costoActual = round2(Number(prod.lastPurchaseCost) || 0);
          const estatus = prod.inventoryStatus || 'active';

          // A. Validar Estatus Activo
          if (estatus !== 'active') {
            console.error(`[Orders] VENTA RECHAZADA: El producto ${prod.title} está inactivo o descontinuado (Estatus: ${estatus})`);
            throw new Error(`El producto "${prod.title}" ya no está disponible para la venta. Por favor, elimínalo de tu carrito.`);
          }

          // B. Validar Precio Mayor a Cero
          if (precioActual <= 0) {
            console.error(`[Orders] VENTA RECHAZADA: El producto ${prod.title} tiene un precio de cero o menor ($${precioActual})`);
            throw new Error(`El producto "${prod.title}" no tiene un precio válido. Por favor, elimínalo de tu carrito.`);
          }

          // Pre-venta: C (precio<costo), D (existencia) y E (coherencia de precio)
          // NO se validan al tomar el pedido. Se validan al FACTURAR (despacho
          // parcial si falta stock, precio recalculado a la tasa del día).
          if (!data.esPreventa) {
          // C. Validar Precio nunca inferior al Costo
          if (costoActual > 0 && precioActual < costoActual) {
            console.error(`[Orders] VENTA RECHAZADA: El precio de ${prod.title} ($${precioActual}) es inferior a su costo ($${costoActual})`);
            throw new Error(`El precio del producto "${prod.title}" no cumple con las políticas de venta. Por favor, actualiza tu carrito.`);
          }

          // D. Validar Existencia
          if (solicitado > disponible) {
            if (prod.isCombo && prod.comboProducts && Array.isArray(prod.comboProducts)) {
              for (const compItem of prod.comboProducts) {
                const compProductRef = Array.isArray(compItem.product) ? compItem.product[0] : compItem.product;
                const compProductId = typeof compProductRef === 'object' ? compProductRef?.id || compProductRef?._id : compProductRef;
                if (!compProductId) continue;

                const comp = await req.payload.findByID({
                  collection: 'productos',
                  id: compProductId,
                  depth: 0
                });

                if (comp) {
                  const reqQty = Number(compItem.quantity) || 1;
                  const totalReq = solicitado * reqQty;
                  const compDisp = round4(Number(comp.stockMain) || 0);
                  if (totalReq > compDisp) {
                    console.error(`[Orders] VENTA FALLIDA: Stock de componente insuficiente. Componente: ${comp.title}, Requerido: ${totalReq}, Disponible: ${compDisp}`);
                    throw new Error(`Lo sentimos, el producto "${comp.title}" (componente de "${prod.title}") ya no tiene stock suficiente en Sala (Requerido: ${totalReq}, Disponible: ${compDisp}). Por favor actualiza tu carrito.`);
                  }
                }
              }
            }
            console.error(`[Orders] VENTA FALLIDA: Stock insuficiente en SALA para ${prod.title}. Solicitado: ${solicitado}, Disponible: ${disponible}`);
            throw new Error(`Lo sentimos, el producto "${prod.title}" ya no tiene stock suficiente en Sala (Disponible: ${disponible}). Por favor actualiza tu carrito.`);
          }

          // E. Validar Coherencia de Precio (para evitar ventas con precios viejos congelados en el carrito)
          if (precioCarrito !== precioActual) {
            console.warn(`[Orders] VENTA RECHAZADA: Cambio de precio en ${prod.title}. DB: ${precioActual}, Carrito: ${precioCarrito}`);
            throw new Error(`El precio del producto "${prod.title}" ha cambiado de $${precioCarrito} a $${precioActual}. Por favor refresca tu carrito.`);
          }
          } // fin if (!data.esPreventa)
        }
      }
      console.log(`[Orders] Validación completada exitosamente.`);
    }
    // 11. BARRERA DE PAGO: Validación estricta unificada de todos los medios (Fase 44.6)
    const orderTotalUsd = Number(data.total) || 0;
    const rawRate = data.exchangeRate || 1;
    const exchangeRateStr = String(rawRate).replace(',', '.');
    const exchangeRate = Number(exchangeRateStr) || 1;
    const orderTotalBs = round2(orderTotalUsd * exchangeRate);
    data.totalBs = orderTotalBs;

    console.log(`[Orders] Iniciando validación de pago unificado (Fase 44.6)`);
    console.log(`[Orders] Total USD: ${orderTotalUsd}, Tasa: ${exchangeRate}, Total Bs: ${orderTotalBs}`);

    let totalPaidBs = 0;

    // A. Sumar Pagos Bancarios (Siempre en Bolívares)
    if (data.bankInfo && Array.isArray(data.bankInfo)) {
      for (const p of data.bankInfo) {
        if (p.transaction && p.transaction.trim().length > 0) {
          if (p.transaction.trim().length < 6) {
            throw new Error(`La referencia de transacción bancaria '${p.transaction}' es insuficiente. Debe tener al menos 6 dígitos.`);
          }
          totalPaidBs += Number(p.amount) || 0;
        }
      }
    }

    // B. Sumar Pagos en Efectivo (USD o VES)
    const activeRateForUSD = (data.isSpecialExchangeUsed && data.specialExchangeRate) 
      ? Number(data.specialExchangeRate) 
      : exchangeRate;

    if (data.paymentCash && Array.isArray(data.paymentCash)) {
      for (const p of data.paymentCash) {
        const amt = Number(p.amount) || 0;
        if (amt > 0) {
          const amtBs = p.currency === 'USD' ? (amt * activeRateForUSD) : amt;
          totalPaidBs += amtBs;
          console.log(`[Orders] Efectivo registrado: ${amt} ${p.currency} (Equiv. Bs ${amtBs.toFixed(2)}${data.isSpecialExchangeUsed ? ' - MODO ESPECIAL' : ''})`);
        }
      }
    }

    // C. Sumar Vueltos (USD o VES)
    let totalChangeBs = 0;
    if (data.change && Array.isArray(data.change)) {
      for (const c of data.change) {
        const amt = Number(c.amount) || 0;
        if (amt > 0) {
          const amtBs = c.currency === 'USD' ? (amt * activeRateForUSD) : amt;
          totalChangeBs += amtBs;
          console.log(`[Orders] Vuelto registrado: ${amt} ${c.currency} (Equiv. Bs ${amtBs.toFixed(2)})`);
        }
      }
    }

    // D. Verificación Total Final (Umbral de 0.50 Bs para mayor tolerancia en la Fase 45.1)
    const netPaidBs = totalPaidBs - totalChangeBs;
    console.log(`[Orders] Resumen de Caja: Recibido Bs ${totalPaidBs.toFixed(2)}, Devuelto Bs ${totalChangeBs.toFixed(2)}, Neto Bs ${netPaidBs.toFixed(2)}`);
    
    // Solo validar si hay algún intento de pago o si el total es > 0.
    // Pre-venta: sin pago al crear el pedido (se cobra al facturar) -> no validar.
    if (!data.esPreventa && orderTotalBs > 0.10) {
      if (netPaidBs < (orderTotalBs - 0.50)) {
        const missingBs = (orderTotalBs - netPaidBs).toFixed(2);
        const missingUsd = (Number(missingBs) / activeRateForUSD).toFixed(2);
        const errorMsg = `Pago insuficiente. Neto: Bs ${netPaidBs.toFixed(2)}, Requerido: Bs ${orderTotalBs.toFixed(2)}. Faltan Bs ${missingBs}`;
        console.error(`[Orders] ERROR DE VALIDACIÓN: ${errorMsg}`);
        throw new Error(`El pago neto recibido (Bs ${netPaidBs.toFixed(2)}) es insuficiente. Faltan Bs ${missingBs} (aprox. $${missingUsd}) para completar los Bs ${orderTotalBs.toFixed(2)} requeridos.`);
      }

      if (netPaidBs > (orderTotalBs + 0.50)) {
        const excessBs = (netPaidBs - orderTotalBs).toFixed(2);
        const excessUsd = (Number(excessBs) / activeRateForUSD).toFixed(2);
        const errorMsg = `Pago excedente. Neto: Bs ${netPaidBs.toFixed(2)}, Requerido: Bs ${orderTotalBs.toFixed(2)}. Sobran Bs ${excessBs}`;
        console.error(`[Orders] ERROR DE VALIDACIÓN: ${errorMsg}`);
        throw new Error(`El pago neto recibido (Bs ${netPaidBs.toFixed(2)}) es superior al total de la orden. Por favor, registre el vuelto de Bs ${excessBs} (aprox. $${excessUsd}) para cuadrar la caja.`);
      }
    }
    console.log(`[Orders] Validación de pago exitosa.`);
    
  }

  return data;
};

const afterChangeHook: CollectionAfterChangeHook = async ({
  doc, // full document data
  req, // full express request
  previousDoc, // document data before updating the collection
  operation, // name of the operation ie. 'create', 'update'
}) => {
  if (operation == "create") {
    // Verificar si la orden fue creada por un vendedor
    // Para relaciones polimórficas, la estructura es { relationTo: 'collection', value: { id, ... } }
    let createdByVendedor = false;
    if (doc.createdBy) {
      if (typeof doc.createdBy === 'object' && doc.createdBy.relationTo) {
        // Formato polimórfico: { relationTo: 'vendedores', value: { id, ... } }
        createdByVendedor = doc.createdBy.relationTo === 'vendedores';
      } else if (typeof doc.createdBy === 'object' && doc.createdBy.collection) {
        // Formato poblado: { collection: 'vendedores', ... }
        createdByVendedor = doc.createdBy.collection === 'vendedores';
      }
    }

    // Integración con Kommo CRM: crear lead y enviar WhatsApp
    // Se ejecuta de forma asíncrona para no bloquear la creación de la orden
    kommoIntegration.processOrder(doc).catch((error) => {
      console.error('[Orders] Error en integración Kommo (no crítico):', error);
    });

    // NO enviar email si fue creada por un vendedor (según requerimiento)
    if (!createdByVendedor) {
      // Aquí iría la lógica de envío de email si existiera en este hook
      // console.log(`[Orders] Enviando email de confirmación...`);
    } else {
      console.log(`[Orders] Orden creada por vendedor, no se envía email al cliente (pero se procesó en Kommo)`);
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // Nuevo: Lógica de Procesamiento de Cupones (Referidos y Contadores)
    // ─────────────────────────────────────────────────────────────────────────────
    if (doc.couponCode) {
      try {
        console.log(`[Orders] Procesando beneficios de cupón para orden ${doc.number}: ${doc.couponCode}`);
        const couponResult = await req.payload.find({
          collection: "cupones",
          where: { code: { equals: doc.couponCode.toUpperCase().trim() } },
          limit: 1,
        });

        if (couponResult.docs.length > 0) {
          const coupon = couponResult.docs[0] as any;

          // A. Incrementar contador de usos total
          const newUsedCount = (Number(coupon.usedCount) || 0) + 1;
          const updateData: any = { usedCount: newUsedCount };

          // B. Si es referido, acumular crédito para el dueño
          if (coupon.type === "referral" && coupon.referralConfig) {
            const rewardPct = Number(coupon.referralConfig.rewardPercentage) || 0;
            const orderTotal = Number(doc.total) || 0;
            const earnedCredit = (orderTotal * rewardPct) / 100;

            const currentCredit = Number(coupon.referralConfig.accumulatedCredit) || 0;
            const newCredit = currentCredit + earnedCredit;

            updateData.referralConfig = {
              ...coupon.referralConfig,
              accumulatedCredit: newCredit,
            };

            console.log(`[Orders] Referido: Dueño acumula $${earnedCredit.toFixed(2)} (Total: $${newCredit.toFixed(2)})`);

            // C. Verificar umbral para generar cupón de premio
            const threshold = Number(coupon.referralConfig.creditThreshold) || 0;
            if (threshold > 0 && newCredit >= threshold && !coupon.referralConfig.generatedRewardCode) {
              const rewardCode = `PREMIO-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;

              // Crear el cupón de premio automáticamente
              await req.payload.create({
                collection: "cupones",
                data: {
                  code: rewardCode,
                  description: `Premio por referidos para dueño de ${coupon.code}`,
                  type: "fixed",
                  value: threshold,
                  isActive: true,
                  maxUses: 1,
                  maxUsesPerUser: 1,
                  conditions: {
                    allowedUsers: [coupon.referralConfig.ownerId],
                  },
                },
              });

              updateData.referralConfig.generatedRewardCode = rewardCode;
              updateData.referralConfig.accumulatedCredit = newCredit - threshold; // Restar el umbral consumido
              console.log(`[Orders] ¡Umbral alcanzado! Cupón de premio generado: ${rewardCode}`);
            }
          }

          // Aplicar actualizaciones al cupón
          await req.payload.update({
            collection: "cupones",
            id: coupon.id,
            data: updateData,
          });
        }
      } catch (error) {
        console.error(`[Orders] Error procesando beneficios del cupón:`, error);
      }
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // Nuevo: Lógica de Deducción de Inventario en Kardex (Creación)
    // ─────────────────────────────────────────────────────────────────────────────
    if (!doc.esPreventa && doc.products && Array.isArray(doc.products)) {
      console.log(`[Orders] Generando rebaja de inventario en Kardex para orden ${doc.number || doc.id}`);
      for (const item of doc.products) {
        const qty = Number(item.quantity) || 0;
        if (qty <= 0) continue;

        // product puede venir como string id o como objeto poblado
        const productRef = Array.isArray(item.product) ? item.product[0] : item.product;
        const productId = typeof productRef === 'object' ? productRef?.id || productRef?._id : productRef;

        if (!productId) continue;

        try {
          const prod = await req.payload.findByID({
            collection: 'productos',
            id: productId,
            depth: 0,
          });

          if (prod && prod.isCombo && prod.comboProducts && Array.isArray(prod.comboProducts)) {
            console.log(`[Orders] Producto es un COMBO (${prod.title}). Rebajando sus componentes...`);
            for (const compItem of prod.comboProducts) {
              const compProductRef = Array.isArray(compItem.product) ? compItem.product[0] : compItem.product;
              const compProductId = typeof compProductRef === 'object' ? compProductRef?.id || compProductRef?._id : compProductRef;
              if (!compProductId) continue;

              const compQty = qty * (Number(compItem.quantity) || 1);

              await req.payload.create({
                collection: 'inventory-movements',
                req,
                data: {
                  product: String(compProductId),
                  type: 'out',
                  concept: 'order',
                  warehouse: 'MAIN',
                  quantity: compQty,
                  referenceDocument: `Orden: ${doc.number || doc.id}`,
                  user: req.user ? { relationTo: req.user.collection || 'users', value: req.user.id } : null,
                  notes: `Venta de componente por Combo '${prod.title}' en Orden ${doc.number || doc.id}`,
                }
              });
              console.log(`[Orders] Kardex (Combo Componente): Registrada SALIDA de ${compQty} unidades del producto ${compProductId}`);
            }
          } else {
            await req.payload.create({
              collection: 'inventory-movements',
              req, // Pasar el request para conservar contexto de transacción
              data: {
                product: String(productId),
                type: 'out',
                concept: 'order',
                warehouse: 'MAIN', // Salida obligatoria de sala de ventas
                quantity: qty,
                referenceDocument: `Orden: ${doc.number || doc.id}`,
                user: req.user ? { relationTo: req.user.collection || 'users', value: req.user.id } : null,
                notes: `Venta por Orden ${doc.number || doc.id}`,
              }
            });
            console.log(`[Orders] Kardex: Registrada SALIDA de ${qty} unidades para producto ${productId}`);
          }
        } catch (kardexErr: any) {
          console.error(`[Orders] CRÍTICO: Error registrando salida de inventario Kardex para ${productId}:`, kardexErr);
          // Propagar el error para detener el proceso y, si hay sesión, hacer rollback de la orden
          throw new Error(`Error reservando inventario del producto ${productId}: ${kardexErr.message || 'Desconocido'}`);
        }
      }
    } else if (doc.esPreventa) {
      console.log(`[Orders] Pre-venta: pedido ${doc.number || doc.id} creado SIN descontar stock (se descuenta al facturar).`);
    } else {
      console.log(`[Orders] Kardex: No hay productos para rebajar en la orden ${doc.number}`);
    }
  } else if (operation === 'update') {
    // ─────────────────────────────────────────────────────────────────────────────
    // Nuevo: Lógica de Reversión de Inventario Kardex (Anulación)
    // ─────────────────────────────────────────────────────────────────────────────
    if (doc.status && previousDoc?.status) {
      const currentStatusId = typeof doc.status === 'object' ? doc.status.id : doc.status;
      const prevStatusId = typeof previousDoc.status === 'object' ? previousDoc.status.id : previousDoc.status;

      if (currentStatusId !== prevStatusId) {
        const statusDoc = await req.payload.findByID({
          collection: 'status-orders',
          id: currentStatusId,
        });

        const statusName = statusDoc?.name?.toLowerCase() || '';
        const isCancellation = statusName.includes('anulad') || statusName.includes('cancelad');
        const isFacturado = statusName.includes('facturad');

        // Pre-venta: el stock se descuenta al FACTURAR (no al tomar el pedido).
        // Despacho parcial: si no alcanza, se descuenta lo disponible y se loguea el faltante.
        // Gate !stockAplicado: evita doble descuento si se re-transiciona a Facturado (#4).
        // ponytail: combos no se expanden aquí (mayoreo rara vez usa combos); si hiciera
        // falta, replicar la lógica de componentes del create.
        if (statusDoc && isFacturado && doc.esPreventa && !doc.stockAplicado && doc.products && Array.isArray(doc.products)) {
          console.log(`[Orders] Pre-venta: facturando pedido ${doc.number || doc.id}. Descontando stock (despacho parcial)...`);
          // #5: al facturar se recalcula el precio de cada línea al precio ACTUAL
          // del producto (el del pedido era referencial) y se valida > 0. El total
          // se recomputa como subtotal de productos con la tasa del día.
          // ponytail: recalcula subtotal de productos; NO reaplica IVA/envío/cupón
          // (esa fórmula vive en el front). Para pre-venta mayorista el total es el
          // subtotal; si se requiere IVA/envío al facturar, centralizar esa fórmula.
          let nuevoSubtotal = 0;
          const lineasActualizadas: any[] = [];
          for (const item of doc.products) {
            const qty = Number(item.quantity) || 0;
            if (qty <= 0) { lineasActualizadas.push(item); continue; }
            const productRef = Array.isArray(item.product) ? item.product[0] : item.product;
            const productId = typeof productRef === 'object' ? productRef?.id || productRef?._id : productRef;
            if (!productId) { lineasActualizadas.push(item); continue; }
            try {
              const prod = await req.payload.findByID({ collection: 'productos', id: productId, depth: 0 });
              // Precio actual: sale_price si es > 0, si no price. Validar > 0.
              const precioActual = Number(prod?.sale_price) > 0 ? Number(prod.sale_price) : (Number(prod?.price) || 0);
              if (precioActual <= 0) {
                throw new Error(`El producto "${prod?.title || productId}" no tiene precio válido; no se puede facturar.`);
              }
              if (Number(item.price) !== precioActual) {
                console.log(`[Orders] Pre-venta facturación: precio de ${prod?.title || productId} recalculado ${item.price} → ${precioActual}`);
              }
              nuevoSubtotal += precioActual * qty;
              lineasActualizadas.push({ ...item, price: precioActual });

              const disponible = Number(prod?.stockMain) || 0;
              const aDescontar = Math.min(qty, disponible); // despacho parcial
              if (aDescontar < qty) {
                console.warn(`[Orders] Pre-venta DESPACHO PARCIAL: ${prod?.title || productId} pedido ${qty}, disponible ${disponible}, se descuenta ${aDescontar}. Faltan ${qty - aDescontar}.`);
              }
              if (aDescontar > 0) {
                await req.payload.create({
                  collection: 'inventory-movements',
                  req,
                  data: {
                    product: String(productId),
                    type: 'out',
                    concept: 'order',
                    warehouse: 'MAIN',
                    quantity: aDescontar,
                    referenceDocument: `Pedido facturado: ${doc.number || doc.id}`,
                    user: req.user ? { relationTo: req.user.collection || 'users', value: req.user.id } : null,
                    notes: `Salida por facturación de pedido pre-venta ${doc.number || doc.id}${aDescontar < qty ? ' (parcial)' : ''}`,
                  }
                });
              }
            } catch (factErr: any) {
              console.error(`[Orders] Error facturando pre-venta. Prod: ${productId}`, factErr);
              throw new Error(`Error al facturar el pedido: ${factErr.message}`);
            }
          }
          // Persistir precio recalculado + total + tasa + stockAplicado (Model crudo, sin re-disparar hooks).
          try {
            const rate = Number(doc.exchangeRate) > 0 ? Number(doc.exchangeRate) : 1;
            const totalFinal = round2(nuevoSubtotal);
            const OrdersModel = (req.payload as any).collections?.['ordenes']?.Model;
            if (OrdersModel) {
              await OrdersModel.updateOne(
                { _id: doc.id },
                { $set: { stockAplicado: true, products: lineasActualizadas, total: String(totalFinal), totalBs: round2(totalFinal * rate) } }
              );
            }
          } catch (e) {
            console.error('[Orders] No se pudo persistir recálculo/stockAplicado:', e);
          }
        }

        // ── Reversión por anulación ──
        // Pre-venta: revertir SOLO si ya se había descontado (al facturar) y por la
        // cantidad REALMENTE descontada (movimientos reales), no item.quantity (#3/#8).
        if (statusDoc && isCancellation && doc.esPreventa) {
          if (doc.stockAplicado) {
            console.log(`[Orders] Pre-venta anulada ${doc.number || doc.id}: revirtiendo stock realmente descontado...`);
            try {
              const movs = await req.payload.find({
                collection: 'inventory-movements',
                where: {
                  and: [
                    { referenceDocument: { contains: String(doc.number || doc.id) } },
                    { type: { equals: 'out' } },
                    { concept: { equals: 'order' } },
                  ],
                },
                limit: 500,
                depth: 0,
              });
              const byProduct: Record<string, number> = {};
              for (const m of (movs.docs || [])) {
                const pid = typeof (m as any).product === 'object' ? (m as any).product?.id : (m as any).product;
                if (!pid) continue;
                // Los movimientos 'out' se guardan con cantidad negativa (Kardex);
                // usamos abs para reponer exactamente lo que salió.
                byProduct[pid] = (byProduct[pid] || 0) + Math.abs(Number((m as any).quantity) || 0);
              }
              for (const [pid, q] of Object.entries(byProduct)) {
                if (q <= 0) continue;
                await req.payload.create({
                  collection: 'inventory-movements',
                  req,
                  data: {
                    product: String(pid),
                    type: 'in',
                    concept: 'cancellation',
                    warehouse: 'MAIN',
                    quantity: q,
                    referenceDocument: `Anulación Pedido: ${doc.number || doc.id}`,
                    user: req.user ? { relationTo: req.user.collection || 'users', value: req.user.id } : null,
                    notes: `Reversión de pre-venta anulada ${doc.number || doc.id} (cantidad real descontada)`,
                  },
                });
              }
              const OrdersModel = (req.payload as any).collections?.['ordenes']?.Model;
              if (OrdersModel) await OrdersModel.updateOne({ _id: doc.id }, { $set: { stockAplicado: false } });
            } catch (revErr: any) {
              console.error(`[Orders] Error revirtiendo pre-venta anulada:`, revErr);
              throw new Error(`Error al revertir el pedido anulado: ${revErr.message}`);
            }
          } else {
            console.log(`[Orders] Pre-venta anulada ${doc.number || doc.id}: no había descontado stock, no se revierte.`);
          }
        } else if (statusDoc && isCancellation) {
          console.log(`[Orders] Orden ${doc.number || doc.id} anulada (estado: ${statusDoc.name}). Generando reversión en Kardex...`);
          if (doc.products && Array.isArray(doc.products)) {
            for (const item of doc.products) {
              const qty = Number(item.quantity) || 0;
              if (qty <= 0) continue;

              const productRef = Array.isArray(item.product) ? item.product[0] : item.product;
              const productId = typeof productRef === 'object' ? productRef?.id || productRef?._id : productRef;
              if (!productId) continue;

              try {
                const prod = await req.payload.findByID({
                  collection: 'productos',
                  id: productId,
                  depth: 0,
                });

                if (prod && prod.isCombo && prod.comboProducts && Array.isArray(prod.comboProducts)) {
                  console.log(`[Orders] Anulación de COMBO (${prod.title}). Revirtiendo componentes...`);
                  for (const compItem of prod.comboProducts) {
                    const compProductRef = Array.isArray(compItem.product) ? compItem.product[0] : compItem.product;
                    const compProductId = typeof compProductRef === 'object' ? compProductRef?.id || compProductRef?._id : compProductRef;
                    if (!compProductId) continue;

                    const compQty = qty * (Number(compItem.quantity) || 1);

                    await req.payload.create({
                      collection: 'inventory-movements',
                      req,
                      data: {
                        product: String(compProductId),
                        type: 'in',
                        concept: 'cancellation',
                        warehouse: 'MAIN',
                        quantity: compQty,
                        referenceDocument: `Anulación Orden: ${doc.number || doc.id}`,
                        user: req.user ? { relationTo: req.user.collection || 'users', value: req.user.id } : null,
                        notes: `Reversión de componente por anulación de Combo '${prod.title}' en Orden ${doc.number || doc.id}`,
                      }
                    });
                  }
                } else {
                  await req.payload.create({
                    collection: 'inventory-movements',
                    req,
                    data: {
                      product: String(productId),
                      type: 'in',
                      concept: 'cancellation',
                      warehouse: 'MAIN', // Reversión a sala de ventas
                      quantity: qty,
                      referenceDocument: `Anulación Orden: ${doc.number || doc.id}`,
                      user: req.user ? { relationTo: req.user.collection || 'users', value: req.user.id } : null,
                      notes: `Reversión por anulación de Orden ${doc.number || doc.id}`,
                    }
                  });
                }
              } catch (anulacionErr: any) {
                console.error(`[Orders] CRÍTICO: Error al revertir inventario por anulación. Prod: ${productId}`, anulacionErr);
                throw new Error(`Error revirtiendo inventario del producto ${productId}: ${anulacionErr.message}`);
              }
            }
          }
        }
      }
    }
  }
};

// Hook para revertir inventario cuando se elimina una orden
const beforeDeleteHook: CollectionBeforeDeleteHook = async ({
  id,
  req,
}) => {
  try {
    // Obtener la orden que se va a eliminar
    const order = await req.payload.findByID({
      collection: "ordenes",
      id: id,
      depth: 0, // No poblar relaciones, solo IDs
    });

    if (!order || !order.products || !Array.isArray(order.products)) {
      console.log(`[Orders] No se encontraron productos para revertir en orden ${id}`);
      return;
    }

    console.log(`[Orders] Revirtiendo inventario para orden eliminada ${order.number || id} vía Kardex...`);

    // Revertir el inventario de cada producto usando Kardex
    for (const productItem of order.products) {
      const quantityToRevert = parseInt(productItem.quantity) || 0;

      if (quantityToRevert <= 0) continue;

      const productIds = Array.isArray(productItem.product)
        ? productItem.product
        : [productItem.product];

      for (const productId of productIds) {
        if (!productId) continue;
        const finalId = typeof productId === 'object' ? productId.id || productId._id : productId;

        try {
          const prod = await req.payload.findByID({
            collection: 'productos',
            id: String(finalId),
            depth: 0,
          });

          if (prod && prod.isCombo && prod.comboProducts && Array.isArray(prod.comboProducts)) {
            console.log(`[Orders] Eliminación de orden con COMBO (${prod.title}). Revirtiendo componentes...`);
            for (const compItem of prod.comboProducts) {
              const compProductRef = Array.isArray(compItem.product) ? compItem.product[0] : compItem.product;
              const compProductId = typeof compProductRef === 'object' ? compProductRef?.id || compProductRef?._id : compProductRef;
              if (!compProductId) continue;

              const compQty = quantityToRevert * (Number(compItem.quantity) || 1);

              await req.payload.create({
                collection: 'inventory-movements',
                req,
                data: {
                  product: String(compProductId),
                  type: 'in',
                  concept: 'cancellation',
                  warehouse: 'MAIN',
                  quantity: compQty,
                  referenceDocument: `Eliminación Orden: ${order.number || id}`,
                  user: req.user ? { relationTo: req.user.collection || 'users', value: req.user.id } : null,
                  notes: `Devolución de componente por eliminación de Combo '${prod.title}' en Orden ${order.number || id}`,
                }
              });
            }
          } else {
            // Crear un registro en Kardex tipo 'in' para revertir la salida
            await req.payload.create({
              collection: 'inventory-movements',
              req,
              data: {
                product: String(finalId),
                type: 'in',
                concept: 'cancellation',
                warehouse: 'MAIN', // Devolución por eliminación física de la orden
                quantity: quantityToRevert,
                referenceDocument: `Eliminación Orden: ${order.number || id}`,
                user: req.user ? { relationTo: req.user.collection || 'users', value: req.user.id } : null,
                notes: `Devolución de inventario por eliminación de la orden ${order.number || id} directamente del sistema.`,
              }
            });
            console.log(`[Orders] Inventario revertido vía Kardex para producto ${finalId}`);
          }
        } catch (productError) {
          console.error(`[Orders] Error al revertir inventario del producto ${finalId} en Kardex:`, productError);
        }
      }
    }

    console.log(`[Orders] Inventario revertido exitosamente vía Kardex para orden ${order.number || id}`);
  } catch (error: any) {
    console.error(`[Orders] CRÍTICO: Error al revertir inventario para orden ${id}:`, error);
    // Lanzar error para que la eliminación falle de forma segura si no se puede garantizar el kardex
    throw new Error(`No se pudo eliminar la orden porque falló la actualización del inventario: ${error.message}`);
  }
};

// Hook para poblar productos con datos completos incluyendo rubro
const afterReadHook: CollectionAfterReadHook = async ({
  doc,
  req,
}) => {
  // Evitar sobreescribir el poblado nativo si la petición viene del Panel de Control
  // Esto previene que el campo de "producto" se muestre vacío ("Select a value")
  if (req?.headers?.referer?.includes('/admin')) {
    return doc;
  }

  // Si hay productos, poblar sus datos completos incluyendo el campo 'rubro'
  if (doc.products && Array.isArray(doc.products)) {
    const populatedProducts = await Promise.all(
      doc.products.map(async (productItem: any) => {
        // Función helper para extraer el ID de un producto (puede ser string, objeto con id, o objeto completo)
        const extractProductId = (product: any): string | null => {
          if (!product) return null;
          if (typeof product === 'string') return product;
          if (typeof product === 'object') {
            // Si tiene propiedad 'id', usarla
            if (product.id && typeof product.id === 'string') return product.id;
            // Si no tiene 'id' pero es un ObjectId válido, podría estar en _id
            if (product._id && typeof product._id === 'string') return product._id;
            // Si el objeto tiene todas las propiedades del producto pero no tiene id explícito,
            // intentar usar el _id de MongoDB
            if (product._id) return String(product._id);
          }
          return null;
        };

        if (productItem.product && Array.isArray(productItem.product)) {
          // Si product es un array de IDs u objetos, poblar cada producto
          const populatedProductArray = await Promise.all(
            productItem.product.map(async (productRef: any) => {
              const productId = extractProductId(productRef);
              if (!productId) {
                console.warn(`[Orders afterRead] No se pudo extraer ID del producto:`, productRef);
                return productRef; // Devolver el objeto original si no se puede extraer ID
              }

              try {
                const fullProduct = await req.payload.findByID({
                  collection: "productos",
                  id: productId,
                  depth: 1, // Poblamos relaciones (como imágenes) para permitir re-órdenes con fotos
                });
                return fullProduct;
              } catch (error) {
                console.error(`[Orders afterRead] Error poblando producto ${productId}:`, error);
                return productRef; // Si falla, devolver el objeto original
              }
            })
          );
          return {
            ...productItem,
            product: populatedProductArray,
          };
        } else if (productItem.product) {
          // El producto puede ser un string ID, un objeto con id, o un objeto completo ya poblado
          const productId = extractProductId(productItem.product);

          // Si el producto ya está poblado y tiene rubro, no hacer nada
          if (typeof productItem.product === 'object' && !Array.isArray(productItem.product)) {
            if (productItem.product.rubro) {
              // Ya tiene rubro, no necesita poblar de nuevo
              return productItem;
            }
          }

          // Si no se pudo extraer ID, el producto ya está poblado pero sin rubro
          if (!productId) {
            // Si es un objeto pero no tiene id válido, puede que ya esté poblado pero sin rubro
            // En este caso, intentar obtener el _id de MongoDB
            if (typeof productItem.product === 'object' && productItem.product._id) {
              try {
                const fullProduct = await req.payload.findByID({
                  collection: "productos",
                  id: String(productItem.product._id),
                  depth: 1,
                });
                return {
                  ...productItem,
                  product: fullProduct,
                };
              } catch (error) {
                console.error(`[Orders afterRead] Error poblando producto por _id:`, error);
                return productItem;
              }
            }
            // Si no se puede extraer ID de ninguna forma, devolver el item original
            return productItem;
          }

          // Si tenemos un ID válido, poblar el producto
          try {
            const fullProduct = await req.payload.findByID({
              collection: "productos",
              id: productId,
              depth: 1, // Poblamos relaciones (como imágenes) para permitir re-órdenes con fotos
            });
            return {
              ...productItem,
              product: fullProduct,
            };
          } catch (error) {
            console.error(`[Orders afterRead] Error poblando producto ${productId}:`, error);
            return productItem; // Si falla, devolver el item original
          }
        }

        return productItem;
      })
    );
    doc.products = populatedProducts;
  }
  return doc;
};

const Orders: CollectionConfig = {
  slug: "ordenes",
  access: {
    read: ({ req: { user } }): boolean => {
      // Supervisores, vendedores y admins pueden leer todas las órdenes
      if (user?.collection === 'supervisores' || user?.collection === 'vendedores' || user?.collection === 'admins') {
        return user?.orders?.read !== false; // Permitir si no está explícitamente deshabilitado
      }
      // Usuarios normales solo pueden leer sus propias órdenes
      return user?.orders?.read || false;
    },
    update: ({ req: { user } }): boolean => {
      // Supervisores, vendedores y admins pueden actualizar todas las órdenes
      if (user?.collection === 'supervisores' || user?.collection === 'vendedores' || user?.collection === 'admins') {
        return user?.orders?.update !== false; // Permitir si no está explícitamente deshabilitado
      }
      // Usuarios normales solo pueden actualizar sus propias órdenes
      return user?.orders?.update || false;
    },
    create: ({ req: { user } }): boolean => {
      // Permitir creación a cualquier usuario autenticado (Fase 45.2)
      if (user?.collection === 'users' || user?.collection === 'vendedores' || user?.collection === 'supervisores' || user?.collection === 'admins') {
        return user?.orders?.create !== false; // Permitir si no está explícitamente bloqueado
      }
      return false; // Denegar si no hay sesión
    },
    delete: ({ req: { user } }): boolean => {
      // Solo admins pueden eliminar órdenes
      return user?.collection === 'admins' && (user?.orders?.delete || true);
    },
  },
  admin: {
    useAsTitle: "number",
    hidden: ({ user }: { user: any }) => !user?.menuConfig?.showSales,
    // Columnas visibles en la lista de gestión (status, total, vendedor, pre-venta, fecha).
    defaultColumns: [
      "number",
      "status",
      "total",
      "vendedorCodigo",
      "esPreventa",
      "createdAt",
    ],
  },
  hooks: {
    beforeChange: [beforeChangeHook],
    afterChange: [afterChangeHook],
    beforeDelete: [beforeDeleteHook],
    afterRead: [afterReadHook],
  },
  fields: [
    {
      name: "number",
      label: "Numero de orden",
      type: "text",
      required: false, // Se genera automáticamente
      unique: true,
      admin: {
        readOnly: true,
        description: "Se genera automáticamente al crear la orden",
      },
      access: {
        update: () => false,
        create: () => false, // No permitir que el cliente lo envíe
      },
    },
    {
      name: "total",
      type: "text",
      label: "Total",
      admin: { position: "sidebar" },
      hooks: {
        beforeChange: [({ value }) => round2Str(value)],
      },
      access: {
        update: () => false,
      },
    },
    {
      name: "couponCode",
      type: "text",
      label: "Cupón aplicado",
      required: false,
      admin: {
        position: "sidebar",
        description: "Código del cupón de descuento utilizado en esta orden",
      },
    },
    {
      name: "discountAmount",
      type: "number",
      label: "Monto de descuento ($)",
      required: false,
      defaultValue: 0,
      hooks: {
        beforeChange: [({ value }) => round2(value)],
      },
      admin: {
        position: "sidebar",
        description: "Descuento total aplicado por el cupón",
      },
    },
    {
      name: "withholdingAmount",
      type: "number",
      label: "Monto de Retención (75%)",
      hooks: {
        beforeChange: [({ value }) => round2(value)],
      },
      admin: {
        position: "sidebar",
        description: "Monto de la retención de impuestos aplicada",
      },
      access: {
        update: () => false,
      },
    },
    {
      name: "tax",
      type: "number",
      label: "Monto Total IVA",
      hooks: {
        beforeChange: [({ value }) => round2(value)],
      },
      admin: {
        position: "sidebar",
      },
      access: {
        update: () => false,
      },
    },
    {
      name: "ip",
      label: "IP del cliente",
      type: "text",
      admin: {
        position: "sidebar",
        readOnly: true,
        description: "Dirección IP desde la que se realizó el pedido",
      },
    },
    {
      type: "relationship",
      relationTo: "users",
      name: "user",
      label: "comprador",
      hasMany: false,
      required: false, // Ahora es opcional para permitir compras sin login
      admin: { position: "sidebar" },
    },
    {
      type: "relationship",
      relationTo: ["vendedores", "users"],
      name: "createdBy",
      label: "Creado por (Vendedor/Usuario)",
      hasMany: false,
      required: false,
      admin: {
        position: "sidebar",
        description: "Vendedor o usuario que creó esta orden",
      },
    },
    {
      name: "vendedorCodigo",
      label: "Código del vendedor",
      type: "text",
      required: false,
      admin: {
        position: "sidebar",
        description: "Código del vendedor asociado a esta orden",
      },
    },
    {
      // Pre-venta (venta en calle): el pedido se crea sin pago y sin descontar
      // stock; el descuento y el cobro ocurren al facturar. Ver docs/FLUJO-PREVENTA.md
      name: "esPreventa",
      label: "Es pedido de pre-venta",
      type: "checkbox",
      defaultValue: false,
      admin: {
        position: "sidebar",
        description: "Pedido tomado por un vendedor en calle (cobro contra entrega)",
      },
    },
    {
      // Marca si esta orden ya aplicó su descuento de stock (pre-venta: se aplica
      // al facturar). Evita doble descuento (re-facturar) y reversión de stock que
      // nunca se descontó (anular un pedido no facturado). Ver docs/QA-PREVENTA-BUGS.md
      name: "stockAplicado",
      label: "Stock descontado",
      type: "checkbox",
      defaultValue: false,
      admin: {
        position: "sidebar",
        readOnly: true,
        description: "Indica si el inventario del pedido ya fue descontado (al facturar)",
      },
    },
    {
      // Idempotencia real para evitar pedidos duplicados (reintentos / offline).
      // UUID generado por el cliente; el endpoint /api/pedidos deduplica por este valor.
      name: "idempotencyKey",
      label: "Clave de idempotencia",
      type: "text",
      required: false,
      unique: true,
      index: true,
      admin: {
        position: "sidebar",
        readOnly: true,
        description: "Identificador único del pedido para evitar duplicados",
      },
    },
    {
      name: "guestInfo",
      label: "Información del cliente invitado",
      type: "group",
      fields: [
        {
          name: "name",
          label: "Nombre completo",
          type: "text",
          required: false,
        },
        {
          name: "email",
          label: "Email",
          type: "email",
          required: false,
        },
        {
          name: "phone",
          label: "Teléfono",
          type: "text",
          required: false,
        },
      ],
      admin: {
        position: "sidebar",
        condition: (data: any) => !data.user, // Solo mostrar si no hay usuario
      },
    },
    {
      type: "relationship",
      relationTo: "users",
      name: "tracker",
      label: "Asignar despachador",
      hasMany: false,
      required: false,
    },
    {
      type: "relationship",
      relationTo: "addresses",
      name: "address",
      label: "Direccion de despacho",
      hasMany: false,
      required: false,
      admin: { position: "sidebar" },
    },
    {
      type: "relationship",
      relationTo: "paymentsGateway",
      name: "paymentGateway",
      label: "Medio de pago",
      hasMany: false,
      required: false,
    },
    {
      name: "bankInfo",
      type: "array",
      label: "Pagos Bancarios",
      fields: [
        {
          name: "transaction",
          label: "Número de comprobante",
          type: "text",
          required: false,
        },
        {
          name: "transmitter",
          label: "Nombre del banco emisor",
          type: "text",
          required: false,
        },
        {
          name: "amount",
          label: "Monto cancelado",
          type: "number",
          required: false,
          admin: {
            description: "Monto pagado en esta transacción",
          },
        },
        {
          name: "receipt",
          label: "Comprobante de pago",
          type: "upload",
          relationTo: "financial-docs",
          required: false,
        },
        {
          name: "paymentGateway",
          label: "Medio de Pago",
          type: "relationship",
          relationTo: "paymentsGateway",
          required: false,
          admin: {
            description: "Medio de pago asociado a este abono específico",
          },
        },
      ],
      required: false,
    },
    {
      name: "paymentCash",
      label: "Pago en efectivo",
      type: "array",
      fields: [
        {
          name: "amount",
          label: "Monto",
          type: "number",
          required: true,
        },
        {
          name: "currency",
          label: "Moneda",
          type: "select",
          options: [
            {
              label: "USD",
              value: "USD",
            },
            {
              label: "VES",
              value: "VES",
            },
          ],
          required: true,
        },
        {
          name: "paymentGateway",
          label: "Medio de Pago",
          type: "relationship",
          relationTo: "paymentsGateway",
          required: false,
          admin: {
            description: "Medio de pago asociado a este abono en efectivo",
          },
        },
      ],
      required: false,
    },
    {
      name: "change",
      label: "Vueltos entregados",
      type: "array",
      fields: [
        {
          name: "amount",
          label: "Monto",
          type: "number",
          required: true,
        },
        {
          name: "currency",
          label: "Moneda",
          type: "select",
          options: [
            {
              label: "USD",
              value: "USD",
            },
            {
              label: "VES",
              value: "VES",
            },
          ],
          required: true,
        },
        {
          name: "paymentGateway",
          label: "Medio de Pago",
          type: "relationship",
          relationTo: "paymentsGateway",
          required: false,
          admin: {
            description: "Pasarela desde donde se emitió el vuelto",
          },
        },
      ],
      required: false,
    },
    {
      name: "totalBs",
      label: "Total (Bs)",
      type: "number",
      admin: {
        position: "sidebar",
        readOnly: true,
        description: "Total de la orden en Bolívares calculado al momento de la venta"
      },
      hooks: {
        beforeChange: [({ value }) => round2(value)],
      },
    },
    {
      name: "notes",
      label: "Notas",
      type: "text",
      required: false,
      access: {
        update: () => false,
      },
    },
    {
      name: "exchange",
      label: "Tasa de cambio (Documento)",
      type: "relationship",
      relationTo: "exchange",
      hasMany: false,
      required: true,
      admin: { position: "sidebar" },
    },
    {
      name: "exchangeRate",
      label: "Tasa de cambio (Valor Histórico)",
      type: "number",
      required: false,
      admin: {
        position: "sidebar",
        description: "Valor de la tasa al momento de la orden (USD -> BS)"
      },
    },
    {
      name: "specialExchangeRate",
      label: "Tasa de cambio Especial (VIP)",
      type: "number",
      required: false,
      admin: {
        position: "sidebar",
        description: "Valor de la tasa especial aplicada para la recepción de dólares (Ctrl+Shift+D)"
      },
    },
    {
      name: "isSpecialExchangeUsed",
      label: "¿Se usó tasa especial?",
      type: "checkbox",
      defaultValue: false,
      admin: {
        position: "sidebar",
      },
    },
    {
      name: "invoice",
      label: "Datos de facturación",
      type: "relationship",
      relationTo: "invoices",
      hasMany: false,
      required: true,
      admin: { position: "sidebar" },
    },
    {
      name: "status",
      label: "Estado de la orden",
      type: "relationship",
      relationTo: "status-orders",
      hasMany: false,
      admin: { position: "sidebar" },
    },
    {
      name: "products",
      type: "array",
      label: "Productos",
      minRows: 1,
      required: true,
      admin: {
        components: {
          RowLabel: ({ data, index }: any) => {
            let productName = '';
            if (data?.product && Array.isArray(data.product) && data.product.length > 0) {
              const p = data.product[0];
              productName = typeof p === 'object' ? p.title : p;
            } else if (data?.product && typeof data.product === 'object') {
              productName = data.product.title;
            } else if (data?.product) {
              productName = data.product;
            }
            return productName ? `Producto: ${productName}` : `Producto ${String(index).padStart(2, '0')}`;
          },
        },
      },
      fields: [
        {
          name: "quantity",
          type: "text",
          label: "cantidad",
          defaultValue: "1",
          hooks: {
            beforeChange: [({ value }) => round4Str(value)],
          },
          access: {
            update: () => false,
          },
        },
        {
          name: "price",
          type: "text",
          label: "price",
          hooks: {
            beforeChange: [({ value }) => round2Str(value)],
          },
          access: {
            update: () => false,
          },
        },
        {
          name: "taxTotal",
          type: "number",
          label: "IVA Total ($)",
          defaultValue: 0,
          hooks: {
            beforeChange: [({ value }) => round2(value)],
          },
          access: {
            update: () => false,
          },
        },
        {
          name: "product",
          label: "producto",
          type: "relationship",
          relationTo: "productos",
          hasMany: true,
          required: true,
          access: {
            update: () => false,
          },
        },
      ],
    },
  ],
};

export default Orders;
