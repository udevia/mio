import axios from 'axios';
/**
 * Cliente para integración con Kommo CRM
 * Documentación: https://www.kommo.com/developers/
 */

interface KommoConfig {
  clientId: string;
  clientSecret: string;
  redirectUri?: string; // Opcional para integración privada con tokens de larga duración
  subdomain: string; // El subdominio de tu cuenta Kommo (ej: "tuempresa")
  accessToken?: string;
  refreshToken?: string;
  useLongLivedToken?: boolean; // Si es true, usa token de larga duración (solo integración privada)
}

interface KommoContact {
  name?: string;
  first_name?: string;
  last_name?: string;
  email?: string; // Para búsqueda
  phone?: string; // Para búsqueda
  custom_fields_values?: Array<{
    field_id: number;
    values: Array<{ value: string | number; enum_code?: string; enum_id?: number }>;
  }>;
}

interface KommoLead {
  name: string;
  price?: number;
  responsible_user_id?: number;
  pipeline_id?: number;
  status_id?: number;
  contacts_id?: number[]; // Deprecated but kept for compatibility
  _embedded?: {
    contacts?: Array<{ id: number }>;
  };
  custom_fields_values?: Array<{
    field_id: number;
    values: Array<{ value: string | number }>;
  }>;
}

interface KommoWhatsAppMessage {
  entity_id: number; // ID del contacto o lead
  entity_type: 'contacts' | 'leads';
  message_type: 'template' | 'text';
  template_id?: string; // ID de la plantilla (solo para message_type: 'template')
  template_params?: Record<string, string>; // Parámetros de la plantilla
  text?: string; // Texto libre (solo para message_type: 'text')
}

export class KommoClient {
  private config: KommoConfig;
  private baseUrl: string;

  constructor(config: KommoConfig) {
    this.config = {
      ...config,
      clientId: config.clientId?.trim(),
      clientSecret: config.clientSecret?.trim(),
      subdomain: config.subdomain?.trim().replace('.kommo.com', ''),
      accessToken: config.accessToken?.trim(),
      refreshToken: config.refreshToken?.trim(),
    };
    this.baseUrl = `https://${this.config.subdomain}.kommo.com/api/v4`;
  }

  /**
   * Verificar conexión (obtener info de la cuenta)
   */
  async checkConnection(): Promise<any> {
    return this.makeRequest('/account');
  }

  /**
   * Obtener información detallada de la cuenta
   */
  async getAccountInfo(): Promise<any> {
    return this.makeRequest('/account?with=amojo_id,amojo_rights,users,version');
  }

  /**
   * Obtener pipelines y estados
   */
  async getPipelines(): Promise<any> {
    return this.makeRequest('/leads/pipelines');
  }

  /**
   * Obtener canales de chat conectados
   */
  async getChannels(): Promise<any> {
    return this.makeRequest('/chats/channels');
  }

  /**
   * Obtener campos personalizados de contactos
   */
  async getContactCustomFields(): Promise<any> {
    return this.makeRequest('/contacts/custom_fields');
  }

  /**
   * Obtener campos personalizados de leads
   */
  async getLeadCustomFields(): Promise<any> {
    return this.makeRequest('/leads/custom_fields');
  }

  /**
   * Crear un nuevo campo personalizado en Leads
   */
  async createLeadCustomField(fieldData: { name: string; type: string }): Promise<any> {
    return this.makeRequest('/leads/custom_fields', {
      method: 'POST',
      body: JSON.stringify([fieldData]),
    });
  }

  /**
   * Obtener token de acceso usando refresh token
   * Para integración privada con tokens de larga duración, no es necesario refrescar
   */
  private async refreshAccessToken(): Promise<string> {
    // Si se usa token de larga duración (integración privada), no refrescar
    if (this.config.useLongLivedToken && this.config.accessToken) {
      return this.config.accessToken;
    }

    if (!this.config.refreshToken) {
      throw new Error('No hay refresh token configurado');
    }

    const requestBody: any = {
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: this.config.refreshToken,
    };

    if (this.config.redirectUri) {
      requestBody.redirect_uri = this.config.redirectUri;
    }

    try {
      const response = await axios.post('https://www.kommo.com/oauth2/access_token', requestBody);
      const data = response.data;
      this.config.accessToken = data.access_token;
      this.config.refreshToken = data.refresh_token;
      return data.access_token;
    } catch (error: any) {
      const errorMsg = error.response?.data ? JSON.stringify(error.response.data) : error.message;
      throw new Error(`Error al refrescar token: ${errorMsg}`);
    }
  }

  /**
   * Realizar petición autenticada a la API de Kommo
   */
  private async makeRequest(
    endpoint: string,
    options: any = {}
  ): Promise<any> {
    if (!this.config.accessToken) {
      console.warn('[Kommo] No hay Access Token configurado, intentando refrescar...');
      await this.refreshAccessToken();
    }

    const token = this.config.accessToken || '';
    const tokenLength = token.length;
    const tokenPreview = `${token.substring(0, 10)}...${token.substring(tokenLength - 10)}`;
    const url = `${this.baseUrl}${endpoint}`;
    
    console.log(`[Kommo] Request: ${options.method || 'GET'} ${url}`);
    console.log(`[Kommo] Token Debug: Length=${tokenLength}, Preview=${tokenPreview}`);

    try {
      const response = await axios({
        url,
        method: options.method || 'GET',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          Authorization: `Bearer ${token}`,
          ...options.headers,
        },
        data: options.body ? JSON.parse(options.body) : undefined,
      });

      return response.data;
    } catch (error: any) {
      // Si el token expiró, intentar refrescar y reintentar
      if (error.response?.status === 401 && this.config.refreshToken) {
        console.log('[Kommo] Token expirado, refrescando...');
        await this.refreshAccessToken();
        return this.makeRequest(endpoint, options);
      }

      const status = error.response?.status;
      const data = error.response?.data ? JSON.stringify(error.response.data) : error.message;
      console.error(`[Kommo] API Error: ${status} - ${data}`);
      throw new Error(`Kommo API Error: ${status} - ${data}`);
    }
  }

  /**
   * Crear o buscar contacto en Kommo
   */
  async createOrFindContact(contactData: KommoContact): Promise<number> {
    try {
      // Primero intentar buscar contacto por email o teléfono
      const searchQuery = contactData.email || contactData.phone;
      
      if (searchQuery) {
        const searchResponse = await this.makeRequest(
          `/contacts?query=${encodeURIComponent(searchQuery)}`
        );

        if (searchResponse?._embedded?.contacts?.length > 0) {
          const existingContact = searchResponse._embedded.contacts[0];
          console.log(`[Kommo] Contacto existente encontrado: ${existingContact.id}`);
          return existingContact.id;
        }
      }

      // Si no existe, crear nuevo contacto
      const createResponse = await this.makeRequest('/contacts', {
        method: 'POST',
        body: JSON.stringify([contactData]),
      });

      if (createResponse._embedded?.contacts?.length > 0) {
        const newContact = createResponse._embedded.contacts[0];
        console.log(`[Kommo] Nuevo contacto creado: ${newContact.id}`);
        return newContact.id;
      }

      throw new Error('No se pudo crear el contacto');
    } catch (error) {
      console.error('[Kommo] Error al crear/buscar contacto:', error);
      throw error;
    }
  }

  /**
   * Crear lead en Kommo
   */
  async createLead(leadData: KommoLead): Promise<number> {
    try {
      // Asegurar formato v4 para contactos si se pasó contacts_id
      if (leadData.contacts_id && leadData.contacts_id.length > 0 && !leadData._embedded) {
        leadData._embedded = {
          contacts: leadData.contacts_id.map(id => ({ id }))
        };
        // Opcional: eliminar el campo viejo para evitar confusión, aunque la API suele ignorarlo
      }

      const createResponse = await this.makeRequest('/leads', {
        method: 'POST',
        body: JSON.stringify([leadData]),
      });

      if (createResponse._embedded?.leads?.length > 0) {
        const newLead = createResponse._embedded.leads[0];
        console.log(`[Kommo] Nuevo lead creado: ${newLead.id}`);
        return newLead.id;
      }

      throw new Error('No se pudo crear el lead');
    } catch (error) {
      console.error('[Kommo] Error al crear lead:', error);
      throw error;
    }
  }

  /**
   * Enviar plantilla de WhatsApp a través de Kommo
   */
  async sendWhatsAppTemplate(
    messageData: KommoWhatsAppMessage
  ): Promise<void> {
    try {
      // Intentar usar el endpoint estándar de WhatsApp
      // Nota: Si es WhatsApp Lite, este endpoint podría variar
      const endpoint = messageData.message_type === 'template' 
        ? '/chats/whatsapp/send' 
        : '/chats/messages'; // Placeholder para texto libre

      const response = await this.makeRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify(messageData),
      });

      console.log(`[Kommo] Mensaje de WhatsApp enviado (${messageData.message_type}):`, response);
    } catch (error) {
      console.error('[Kommo] Error al enviar mensaje de WhatsApp:', error);
    }
  }

  /**
   * Crear lead y enviar WhatsApp en un solo flujo
   */
  async createLeadAndSendWhatsApp(
    leadData: KommoLead,
    contactData: KommoContact,
    whatsappTemplateId: string,
    whatsappParams?: Record<string, string>
  ): Promise<{ leadId: number; contactId: number }> {
    try {
      // 1. Crear o buscar contacto
      const contactId = await this.createOrFindContact(contactData);

      // 2. Crear lead asociado al contacto
      const leadWithContact = {
        ...leadData,
        contacts_id: [contactId],
      };
      const leadId = await this.createLead(leadWithContact);

      // 3. Enviar plantilla de WhatsApp
      await this.sendWhatsAppTemplate({
        entity_id: contactId,
        entity_type: 'contacts',
        message_type: 'template',
        template_id: whatsappTemplateId,
        template_params: whatsappParams,
      });

      return { leadId, contactId };
    } catch (error) {
      console.error('[Kommo] Error en flujo completo:', error);
      throw error;
    }
  }
}

