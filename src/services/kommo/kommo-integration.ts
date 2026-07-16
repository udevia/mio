/**
 * Servicio de integración con Kommo CRM para órdenes
 */

import payload from 'payload';
import { KommoClient } from './kommo-client';

interface OrderData {
  id: string;
  number: string;
  total: number;
  user?: any;
  guestInfo?: {
    name?: string;
    email?: string;
    phone?: string;
  };
  invoice?: any;
  address?: any;
  products?: Array<{
    product?: any;
    quantity?: number;
    price?: number;
  }>;
  exchange?: any;
  shippingFee?: number;
  tax?: number;
  notes?: string;
}

export class KommoIntegrationService {
  private client: KommoClient | null = null;

  constructor() {
    // Inicializar cliente solo si hay configuración
    const config = this.getConfig();
    if (config && config.clientId && config.clientSecret && config.subdomain) {
      this.client = new KommoClient(config);
      console.log(`[Kommo] Servicio inicializado para el subdominio: ${config.subdomain}`);
      
      // Probar conexión de forma asíncrona
      this.client.checkConnection()
        .then(account => {
          console.log(`[Kommo] Conexión VERIFICADA. Cuenta: ${account.name} (ID: ${account.id})`);
          
          // Obtener info detallada de la cuenta para diagnóstico de canales
          this.client?.getAccountInfo()
            .then(info => {
              console.log('[Kommo] --- DIAGNÓSTICO DE CUENTA ---');
              console.log(`Versión: ${info.version || 'v4'}`);
              console.log(`Amojo ID: ${info.amojo_id || 'No definido'}`);
              console.log('[Kommo] -----------------------------');
            })
            .catch(() => {});

          // Obtener canales de chat para diagnóstico
          this.client?.getChannels()
            .then(res => {
              console.log('[Kommo] --- DIAGNÓSTICO DE CANALES ---');
              if (res && res._embedded && res._embedded.channels) {
                res._embedded.channels.forEach((c: any) => {
                  console.log(`Canal: ${c.name} (ID: ${c.id}, Título: ${c.title}, Tipo: ${c.type})`);
                });
              }
              console.log('[Kommo] -------------------------------');
            })
            .catch(err => {
              console.warn('[Kommo] No se pudieron obtener los canales de chat:', err.message);
            });
          
          // Obtener pipelines para ayudar al usuario con los IDs
          this.client?.getPipelines()
            .then(res => {
              console.log('[Kommo] --- DIAGNÓSTICO DE PIPELINES ---');
              if (res && res._embedded && res._embedded.pipelines) {
                res._embedded.pipelines.forEach((p: any) => {
                  console.log(`Pipeline: ${p.name} (ID: ${p.id})`);
                  if (p._embedded && p._embedded.statuses) {
                    p._embedded.statuses.forEach((s: any) => {
                      console.log(`  - Estado: ${s.name} (ID: ${s.id})`);
                    });
                  }
                });
              }
              console.log('[Kommo] --------------------------------');
            })
            .catch(err => {
              console.warn('[Kommo] No se pudieron obtener los pipelines para diagnóstico:', err.message);
            });

          // Obtener campos de contactos para diagnóstico
          this.client?.getContactCustomFields()
            .then(res => {
              console.log('[Kommo] --- DIAGNÓSTICO DE CAMPOS DE CONTACTO ---');
              if (res && res._embedded && res._embedded.custom_fields) {
                res._embedded.custom_fields.forEach((f: any) => {
                  console.log(`Campo: ${f.name} (ID: ${f.id}, Código: ${f.code})`);
                });
              }
              console.log('[Kommo] ------------------------------------------');
            })
            .catch(err => {
              console.warn('[Kommo] No se pudieron obtener los campos de contacto:', err.message);
            });
        })
        .catch(error => {
          console.error('[Kommo] Error al verificar conexión inicial:', error.message);
        });
    } else {
      const missing = [];
      if (!config.clientId) missing.push('KOMMO_CLIENT_ID');
      if (!config.clientSecret) missing.push('KOMMO_CLIENT_SECRET');
      if (!config.subdomain) missing.push('KOMMO_SUBDOMAIN');
      console.warn(`[Kommo] Configuración incompleta. Faltan: ${missing.join(', ')}. La integración no estará disponible.`);
    }
  }

  /**
   * Obtener configuración desde variables de entorno
   */
  private getConfig() {
    const useLongLivedToken = process.env.KOMMO_USE_LONG_LIVED_TOKEN === 'true';
    
    return {
      clientId: process.env.KOMMO_CLIENT_ID,
      clientSecret: process.env.KOMMO_CLIENT_SECRET,
      redirectUri: process.env.KOMMO_REDIRECT_URI, // Opcional para integración privada
      subdomain: process.env.KOMMO_SUBDOMAIN,
      accessToken: process.env.KOMMO_ACCESS_TOKEN,
      refreshToken: process.env.KOMMO_REFRESH_TOKEN,
      useLongLivedToken: useLongLivedToken, // Para integración privada con tokens de larga duración
    };
  }

  /**
   * Verificar si la integración está habilitada
   */
  private isEnabled(): boolean {
    return this.client !== null;
  }

  /**
   * Obtener información del cliente desde la orden
   */
  private getClientInfo(order: OrderData): {
    name: string;
    email?: string;
    phone?: string;
    dni?: string;
  } {
    // Prioridad: user > guestInfo > invoice
    if (order.user && typeof order.user === 'object') {
      return {
        name: order.user.name || 'Cliente',
        email: order.user.email,
        phone: order.user.phone,
        dni: order.invoice?.dni,
      };
    }

    if (order.guestInfo) {
      return {
        name: order.guestInfo.name || 'Cliente',
        email: order.guestInfo.email,
        phone: order.guestInfo.phone,
        dni: order.invoice?.dni,
      };
    }

    // Fallback a invoice
    if (order.invoice && typeof order.invoice === 'object') {
      return {
        name: order.invoice.name || 'Cliente',
        email: order.invoice.email,
        phone: order.invoice.phone,
        dni: order.invoice.dni,
      };
    }

    return {
      name: 'Cliente',
    };
  }

  /**
   * Formatear productos para el lead
   */
  private formatProducts(order: any): string {
    if (!order.products || !Array.isArray(order.products)) {
      return 'Sin productos';
    }

    const exchangeRate = order.exchange?.price || 0;
    
    const items = order.products.map((item: any) => {
      const productArray = Array.isArray(item.product) ? item.product : (item.product ? [item.product] : []);
      const productObj = productArray[0] || {};
      
      const productName = 
        productObj.title || 
        productObj.name || 
        productObj.nombre || 
        productObj.titulo || 
        'Producto';
      
      const quantity = Number(item.quantity) || 0;
      const priceUsd = Number(item.price) || 0;
      const priceBs = priceUsd * (exchangeRate || 1);
      
      return `${productName} x${quantity} (Bs. ${priceBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`;
    });

    const productsList = items.join('\n');
    const totalUsd = Number(order.total) || 0;
    const totalBs = totalUsd * (exchangeRate || 1);
    
    let totalMsg = `\n\nTOTAL ORDEN: Bs. ${totalBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    
    if (exchangeRate > 0) {
      totalMsg += `\n(Equivalente a: $${totalUsd.toFixed(2)} - Tasa: ${exchangeRate})`;
    }

    return productsList + totalMsg;
  }

  /**
   * Obtener dirección formateada
   */
  private getFormattedAddress(order: OrderData): string {
    if (order.address && typeof order.address === 'object') {
      return order.address.address || '';
    }
    return '';
  }

  /**
   * Formatear teléfono para Kommo (asegurar formato internacional)
   */
  private formatPhone(phone: string): string {
    if (!phone) return '';
    let cleaned = phone.replace(/\D/g, '');
    
    // Si empieza con 0, quitarlo (común en Vzla: 0412 -> 412)
    if (cleaned.startsWith('0')) {
      cleaned = cleaned.substring(1);
    }
    
    // Si no tiene código de país (asumimos +58 para Venezuela por defecto)
    if (cleaned.length === 10) {
      return `+58${cleaned}`;
    }
    
    // Si ya tiene código de país pero no el '+'
    if (cleaned.length > 10 && !phone.startsWith('+')) {
      return `+${cleaned}`;
    }
    
    return phone.startsWith('+') ? phone : `+${cleaned}`;
  }

  /**
   * Procesar orden y crear lead en Kommo
   */
  async processOrder(order: any): Promise<void> {
    if (!this.isEnabled()) {
      console.log('[Kommo] Integración deshabilitada, saltando procesamiento');
      return;
    }

    console.log(`[Kommo] Iniciando procesamiento de orden ${order.number || order.id}`);

    try {
      // Si el objeto order no tiene los campos poblados (vienen solo IDs), buscarlo de nuevo con depth
      // Verificamos también si los productos están poblados (comprobando si el primer producto tiene un objeto en 'product')
      const needsPopulation = 
        typeof order.user === 'string' || 
        typeof order.address === 'string' || 
        typeof order.invoice === 'string' ||
        (Array.isArray(order.products) && order.products.length > 0 && (
          typeof order.products[0].product === 'string' || 
          (Array.isArray(order.products[0].product) && typeof order.products[0].product[0] === 'string')
        ));

      let fullOrder = order;
      if (needsPopulation) {
        console.log(`[Kommo] Poblando datos completos para la orden ${order.number || order.id} (depth: 2)...`);
        fullOrder = await payload.findByID({
          collection: 'ordenes',
          id: order.id,
          depth: 2, // Para traer datos del usuario, dirección, invoice y PRODUCTOS
        });
      }

      const clientInfo = this.getClientInfo(fullOrder);
      const formattedPhone = this.formatPhone(clientInfo.phone || '');
      
      console.log(`[Kommo] Información cliente: ${clientInfo.name} (${clientInfo.email || 'sin email'}, ${formattedPhone || 'sin tlf'})`);
      
      const productsList = this.formatProducts(fullOrder);
      const address = this.getFormattedAddress(fullOrder);
      const exchangeRate = fullOrder.exchange?.price || 0;

      // Preparar datos del contacto
      const contactData: any = {
        name: clientInfo.name,
        first_name: clientInfo.name.split(' ')[0] || clientInfo.name,
        last_name: clientInfo.name.split(' ').slice(1).join(' ') || '',
        email: clientInfo.email,
        phone: formattedPhone,
        custom_fields_values: [
          // Teléfono (ID diagnosticado: 275668)
          ...(formattedPhone
            ? [
                {
                  field_id: parseInt(process.env.KOMMO_PHONE_FIELD_ID || '275668'),
                  values: [{ value: formattedPhone, enum_code: 'WORK' }],
                },
              ]
            : []),
          // Email (ID diagnosticado: 275670)
          ...(clientInfo.email
            ? [
                {
                  field_id: parseInt(process.env.KOMMO_EMAIL_FIELD_ID || '275670'),
                  values: [{ value: clientInfo.email, enum_code: 'WORK' }],
                },
              ]
            : []),
          // Cédula/RIF (ID diagnosticado: 1193862)
          ...(clientInfo.dni
            ? [
                {
                  field_id: parseInt(process.env.KOMMO_DNI_FIELD_ID || '1193862'),
                  values: [{ value: clientInfo.dni }],
                },
              ]
            : []),
        ].filter((field) => field.field_id > 0),
      };

      // Preparar datos del lead
      const leadName = `Orden ${fullOrder.number} - ${clientInfo.name}`;
      const leadPrice = Math.round(Number(fullOrder.total) || 0);

      const leadData = {
        name: leadName,
        price: leadPrice,
        responsible_user_id: parseInt(
          process.env.KOMMO_RESPONSIBLE_USER_ID || '0'
        ) || undefined,
        pipeline_id: parseInt(process.env.KOMMO_PIPELINE_ID || '0') || undefined,
        status_id: parseInt(process.env.KOMMO_STATUS_ID || '0') || undefined,
        custom_fields_values: [
          // Campo personalizado para número de orden (Si existe)
          ...(process.env.KOMMO_ORDER_NUMBER_FIELD_ID
            ? [
                {
                  field_id: parseInt(process.env.KOMMO_ORDER_NUMBER_FIELD_ID),
                  values: [{ value: fullOrder.number }],
                },
              ]
            : []),
          // Campo personalizado para "Lista de Productos" (ID: 1208313)
          ...(process.env.KOMMO_PRODUCTS_FIELD_ID || '1208313'
            ? [
                {
                  field_id: parseInt(process.env.KOMMO_PRODUCTS_FIELD_ID || '1208313'),
                  values: [{ value: productsList }],
                },
              ]
            : []),
          // Campo personalizado para "Direccion de Entrega" (ID: 1208315)
          ...((process.env.KOMMO_ADDRESS_FIELD_ID || '1208315') && address
            ? [
                {
                  field_id: parseInt(process.env.KOMMO_ADDRESS_FIELD_ID || '1208315'),
                  values: [{ value: address }],
                },
              ]
            : []),
          // Campo personalizado para tasa de cambio
          ...(process.env.KOMMO_EXCHANGE_FIELD_ID && exchangeRate
            ? [
                {
                  field_id: parseInt(process.env.KOMMO_EXCHANGE_FIELD_ID),
                  values: [{ value: exchangeRate.toString() }],
                },
              ]
            : []),
          // Campo personalizado para "IP Cliente" (ID: 1208317)
          ...(fullOrder.ip
            ? [
                {
                  field_id: parseInt(process.env.KOMMO_IP_FIELD_ID || '1208317'),
                  values: [{ value: fullOrder.ip }],
                },
              ]
            : []),
        ].filter((field) => field.field_id > 0),
      };

      // Enviar lead y mensaje de WhatsApp
      if (this.client) {
        console.log(`[Kommo] Creando/Buscando contacto...`);
        const contactId = await this.client.createOrFindContact(contactData);

        console.log(`[Kommo] Creando lead asociado al contacto ${contactId}...`);
        const leadWithContact = {
          ...leadData,
          _embedded: {
            contacts: [{ id: contactId }]
          }
        };
        const leadId = await this.client.createLead(leadWithContact);

        // NOTA: No enviamos mensaje directo por API para evitar errores 404 con WhatsApp Lite.
        // La automatización se maneja vía Salesbot en Kommo.
        console.log(`[Kommo] Lead creado con éxito. El Salesbot debería dispararse en el estado ${leadData.status_id}.`);

        console.log(
          `[Kommo] Integración completada con éxito: Lead ID ${leadId}, Contact ID ${contactId}`
        );
      }
    } catch (error: any) {
      console.error('[Kommo] Error crítico al procesar orden:', error.message);
      if (error.stack) console.error(error.stack);
    }
  }
}

// Instancia singleton
export const kommoIntegration = new KommoIntegrationService();
