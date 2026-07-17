/**
 * Cliente de Google Gemini para el agente conversacional
 * Excelente relación precio/calidad, límites muy generosos
 */

import { LLMClient, LLMMessage, LLMTool, LLMResponse } from './llm-client';

export class GeminiClient implements LLMClient {
  private apiKey: string;
  private baseUrl = 'https://generativelanguage.googleapis.com/v1beta';
  private model: string;
  private availableModel: string | null = null; // Cache del modelo disponible
  private lastRequestTime: number = 0; // Para throttling
  private minRequestInterval: number = 2000; // Mínimo 2 segundos entre requests (30 req/min)

  constructor(apiKey: string, model: string = 'gemini-pro') {
    this.apiKey = apiKey;
    this.model = model;
  }

  /**
   * Lista los modelos disponibles y selecciona uno que soporte generateContent
   */
  private async findAvailableModel(): Promise<string> {
    /* istanbul ignore next -- inalcanzable: los llamadores solo invocan findAvailableModel cuando availableModel es null */
    if (this.availableModel) {
      return this.availableModel;
    }

    try {
      const response = await fetch(`${this.baseUrl}/models?key=${this.apiKey}`);
      if (!response.ok) {
        throw new Error(`Error al listar modelos: ${response.status}`);
      }

      const data = await response.json();
      const models = data.models || [];

      // Buscar un modelo que soporte generateContent
      // Prioridad: gemini-1.5-pro, gemini-1.5-flash, gemini-pro, cualquier otro gemini
      const preferredModels = [
        'gemini-1.5-pro',
        'gemini-1.5-flash',
        'gemini-pro',
        'gemini-1.0-pro',
      ];

      for (const preferred of preferredModels) {
        const model = models.find((m: any) => 
          m.name === preferred || m.name?.includes(preferred)
        );
        if (model && model.supportedGenerationMethods?.includes('generateContent')) {
          const modelName = model.name.replace('models/', '');
          console.log(`[Gemini] Modelo disponible encontrado: ${modelName}`);
          this.availableModel = modelName;
          return modelName;
        }
      }

      // Si no encontramos uno preferido, usar el primero que soporte generateContent
      const firstAvailable = models.find((m: any) => 
        m.supportedGenerationMethods?.includes('generateContent') &&
        m.name?.includes('gemini')
      );
      
      if (firstAvailable) {
        const modelName = firstAvailable.name.replace('models/', '');
        console.log(`[Gemini] Usando modelo disponible: ${modelName}`);
        this.availableModel = modelName;
        return modelName;
      }

      throw new Error('No se encontró ningún modelo disponible que soporte generateContent');
    } catch (error: any) {
      console.error('[Gemini] Error al listar modelos:', error.message);
      // Fallback: intentar con gemini-1.5-pro directamente
      return 'gemini-1.5-pro';
    }
  }

  async chat(
    messages: LLMMessage[],
    tools?: LLMTool[],
    temperature: number = 0.7,
    retries: number = 5 // Aumentar reintentos para rate limits
  ): Promise<LLMResponse> {
    // Throttling: esperar si la última petición fue muy reciente
    const now = Date.now();
    const timeSinceLastRequest = now - this.lastRequestTime;
    if (timeSinceLastRequest < this.minRequestInterval) {
      const waitTime = this.minRequestInterval - timeSinceLastRequest;
      console.log(`[Gemini] Throttling: esperando ${waitTime}ms antes de la siguiente petición...`);
      await this.sleep(waitTime);
    }
    this.lastRequestTime = Date.now();

    // Convertir mensajes al formato de Gemini
    const geminiMessages = this.convertMessagesToGemini(messages);

    const body: any = {
      contents: geminiMessages,
      generationConfig: {
        temperature: temperature,
        maxOutputTokens: 2048,
      },
    };

    // Gemini v1beta usa "tools" con "functionDeclarations"
    // Nota: Si no hay tools, no incluimos el campo para evitar errores
    if (tools && tools.length > 0) {
      body.tools = [{
        functionDeclarations: tools.map(tool => ({
          name: tool.function.name,
          description: tool.function.description,
          parameters: this.convertParametersToGemini(tool.function.parameters),
        })),
      }];
    }

    // Si el modelo no está disponible, buscar uno disponible
    if (!this.availableModel) {
      this.model = await this.findAvailableModel();
    }

    for (let attempt = 0; attempt < retries; attempt++) {
      try {
        const url = `${this.baseUrl}/models/${this.model}:generateContent?key=${this.apiKey}`;
        
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        });

        if (!response.ok) {
          const errorText = await response.text();
          let errorData;
          try {
            errorData = JSON.parse(errorText);
          } catch {
            errorData = { error: { message: errorText } };
          }

          // Manejar rate limit (429)
          if (response.status === 429) {
            const errorMessage = errorData.error?.message || errorText;
            
            // Detectar tipo de rate limit
            const isDailyLimit = errorMessage.toLowerCase().includes('daily') || 
                                errorMessage.toLowerCase().includes('quota') ||
                                errorMessage.toLowerCase().includes('day');
            const isMinuteLimit = errorMessage.toLowerCase().includes('minute') ||
                                 errorMessage.toLowerCase().includes('per minute') ||
                                 errorMessage.toLowerCase().includes('tpm');
            
            // Calcular tiempo de espera según el tipo de límite
            let retryAfter: number;
            if (isDailyLimit) {
              // Límite diario: esperar más tiempo (1 hora mínimo)
              retryAfter = 3600; // 1 hora
              console.log(`[Gemini] ⚠️ Límite diario alcanzado. Esto puede indicar que necesitas actualizar tu plan de Google Cloud.`);
            } else if (isMinuteLimit) {
              // Límite por minuto: extraer tiempo o usar 60 segundos
              retryAfter = this.extractRetryAfter(errorMessage) || 60;
            } else {
              // Límite desconocido: usar tiempo extraído o 60 segundos por defecto
              retryAfter = this.extractRetryAfter(errorMessage) || 60;
            }
            
            if (attempt < retries - 1) {
              const waitMinutes = Math.ceil(retryAfter / 60);
              console.log(`[Gemini] ⏳ Rate limit alcanzado. Esperando ${waitMinutes} minuto(s) antes de reintentar (intento ${attempt + 1}/${retries})...`);
              console.log(`[Gemini] 💡 Sugerencia: Considera aumentar el intervalo entre peticiones o actualizar tu plan de Google Cloud.`);
              
              // Aumentar el intervalo mínimo entre requests después de un rate limit
              this.minRequestInterval = Math.min(this.minRequestInterval * 2, 10000); // Máximo 10 segundos
              
              await this.sleep(retryAfter * 1000);
              continue;
            } else {
              const waitMinutes = Math.ceil(retryAfter / 60);
              throw new Error(
                `Gemini API rate limit alcanzado después de ${retries} intentos. ` +
                `Espera aproximadamente ${waitMinutes} minuto(s) antes de intentar de nuevo. ` +
                `Si el problema persiste, considera actualizar tu plan de Google Cloud para obtener límites más altos.`
              );
            }
          }

          // Si el modelo no está disponible (404), buscar uno disponible
          if (response.status === 404) {
            console.log(`[Gemini] Modelo ${this.model} no disponible, buscando modelo alternativo...`);
            this.availableModel = null; // Limpiar cache
            this.model = await this.findAvailableModel();
            // Continuar con el siguiente intento usando el nuevo modelo
            continue;
          }

          // Otros errores
          throw new Error(`Gemini API error: ${response.status} - ${errorText}`);
        }

        const data = await response.json();
        return this.convertGeminiResponseToLLM(data);
      } catch (error: any) {
        if (attempt === retries - 1) {
          throw error;
        }
        
        if (error.message && !error.message.includes('rate limit')) {
          console.log(`[Gemini] Error en intento ${attempt + 1}/${retries}. Reintentando...`);
          await this.sleep(2000 * (attempt + 1));
        }
      }
    }

    throw new Error('Error inesperado en Gemini API');
  }

  /**
   * Convierte mensajes del formato LLM al formato de Gemini
   */
  private convertMessagesToGemini(messages: LLMMessage[]): any[] {
    const geminiContents: any[] = [];
    
    for (const msg of messages) {
      // Gemini no tiene "system" role, lo convertimos a "user"
      if (msg.role === 'system') {
        geminiContents.push({
          role: 'user',
          parts: [{ text: `[Sistema]: ${msg.content}` }],
        });
      } else if (msg.role === 'user' || msg.role === 'assistant') {
        geminiContents.push({
          role: msg.role === 'user' ? 'user' : 'model',
          parts: [{ text: msg.content }],
        });
      } else if (msg.role === 'tool') {
        // Gemini maneja tool calls de forma diferente
        // Por ahora, los ignoramos o los convertimos a texto
        geminiContents.push({
          role: 'user',
          parts: [{ text: `[Resultado de herramienta]: ${msg.content}` }],
        });
      }
    }
    
    return geminiContents;
  }

  /**
   * Convierte parámetros de funciones al formato de Gemini
   * Gemini requiere que 'required' sea un array de strings a nivel de parameters,
   * no un booleano dentro de cada propiedad
   */
  private convertParametersToGemini(parameters: any): any {
    const properties = parameters.properties || {};
    const required: string[] = parameters.required ? [...parameters.required] : [];
    
    // Extraer 'required: true' de las propiedades individuales y agregarlas al array required
    const cleanedProperties: any = {};
    for (const [key, value] of Object.entries(properties)) {
      const prop = value as any;
      const cleanedProp: any = { ...prop };
      
      // Si la propiedad tiene 'required: true', agregarla al array required y eliminarla de la propiedad
      if (prop.required === true) {
        if (!required.includes(key)) {
          required.push(key);
        }
        delete cleanedProp.required;
      }
      
      cleanedProperties[key] = cleanedProp;
    }
    
    // Gemini usa JSON Schema
    return {
      type: 'object',
      properties: cleanedProperties,
      required: required.length > 0 ? required : undefined, // Solo incluir si hay requeridos
    };
  }

  /**
   * Convierte respuesta de Gemini al formato LLM estándar
   */
  private convertGeminiResponseToLLM(geminiResponse: any): LLMResponse {
    const candidate = geminiResponse.candidates?.[0];
    const content = candidate?.content?.parts?.[0]?.text || '';
    const finishReason = candidate?.finishReason || 'stop';
    
    // Extraer tool calls si los hay
    const toolCalls: any[] = [];
    if (candidate?.content?.parts) {
      for (const part of candidate.content.parts) {
        if (part.functionCall) {
          toolCalls.push({
            id: `call_${Date.now()}_${Math.random()}`,
            type: 'function',
            function: {
              name: part.functionCall.name,
              arguments: JSON.stringify(part.functionCall.args || {}),
            },
          });
        }
      }
    }

    return {
      id: geminiResponse.modelVersion || `gemini-${Date.now()}`,
      choices: [{
        index: 0,
        message: {
          role: 'assistant',
          content: content,
          tool_calls: toolCalls.length > 0 ? toolCalls : undefined,
        },
        finish_reason: finishReason,
      }],
      usage: {
        prompt_tokens: geminiResponse.usageMetadata?.promptTokenCount || 0,
        completion_tokens: geminiResponse.usageMetadata?.candidatesTokenCount || 0,
        total_tokens: geminiResponse.usageMetadata?.totalTokenCount || 0,
      },
    };
  }

  private extractRetryAfter(message: string): number | null {
    if (!message) return null;
    
    // Buscar diferentes formatos de tiempo
    // "retry after 60 seconds"
    let match = message.match(/retry after ([\d.]+)\s*(?:second|sec)/i);
    if (match) return Math.ceil(parseFloat(match[1]));
    
    // "retry after 1 minute"
    match = message.match(/retry after ([\d.]+)\s*(?:minute|min)/i);
    if (match) return Math.ceil(parseFloat(match[1]) * 60);
    
    // "retry after 1 hour"
    match = message.match(/retry after ([\d.]+)\s*(?:hour|hr)/i);
    if (match) return Math.ceil(parseFloat(match[1]) * 3600);
    
    // "60 seconds"
    match = message.match(/([\d.]+)\s*(?:second|sec)/i);
    if (match) return Math.ceil(parseFloat(match[1]));
    
    // "1 minute"
    match = message.match(/([\d.]+)\s*(?:minute|min)/i);
    if (match) return Math.ceil(parseFloat(match[1]) * 60);
    
    return null;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

