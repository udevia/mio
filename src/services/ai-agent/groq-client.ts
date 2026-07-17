/**
 * Cliente de Groq para el agente conversacional
 * Groq ofrece inferencia ultra-rápida de modelos LLM
 */

import { LLMClient, LLMMessage, LLMTool, LLMResponse } from './llm-client';

export class GroqClient implements LLMClient {
  private apiKey: string;
  private baseUrl = 'https://api.groq.com/openai/v1';
  private model: string;

  constructor(apiKey: string, model: string = 'mixtral-8x7b-32768') {
    this.apiKey = apiKey;
    this.model = model;
  }

  async chat(
    messages: LLMMessage[],
    tools?: LLMTool[],
    temperature: number = 0.7,
    retries: number = 3
  ): Promise<LLMResponse> {
    const body: any = {
      model: this.model,
      messages,
      temperature,
      max_tokens: 2048, // Reducido para evitar rate limits
    };

    if (tools && tools.length > 0) {
      body.tools = tools;
      body.tool_choice = 'auto';
    }

    let attempt = -1;
    while (attempt < retries - 1) {
      attempt++;
      try {
        const response = await fetch(`${this.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.apiKey}`,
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
            const retryAfter = errorData.error?.retry_after || 
                              this.extractRetryAfter(errorMessage) || 
                              15; // Default 15 segundos
            
            // Verificar si es límite diario (TPD) o por minuto (TPM)
            const isDailyLimit = errorMessage.includes('tokens per day') || errorMessage.includes('TPD');
            const isMinuteLimit = errorMessage.includes('tokens per minute') || errorMessage.includes('TPM');
            
            if (isDailyLimit) {
              // Límite diario: no tiene sentido reintentar inmediatamente
              const waitTime = Math.ceil(retryAfter / 60); // Convertir a minutos
              throw new Error(
                `Límite diario de tokens alcanzado en Groq API. ` +
                `Has usado tu cuota diaria (100,000 tokens). ` +
                `Espera aproximadamente ${waitTime} minutos o actualiza tu plan en https://console.groq.com/settings/billing`
              );
            }
            
            // Límite por minuto: reintentar después de esperar
            if (isMinuteLimit && attempt < retries - 1) {
              console.log(`[Groq] Rate limit por minuto alcanzado. Esperando ${retryAfter}s antes de reintentar (intento ${attempt + 1}/${retries})...`);
              await this.sleep(retryAfter * 1000);
              continue; // Reintentar
            } else if (isMinuteLimit) {
              throw new Error(
                `Límite de tokens por minuto alcanzado. Espera ${retryAfter} segundos antes de intentar de nuevo.`
              );
            }
            
            // Otro tipo de rate limit
            if (attempt < retries - 1) {
              console.log(`[Groq] Rate limit alcanzado. Esperando ${retryAfter}s antes de reintentar (intento ${attempt + 1}/${retries})...`);
              await this.sleep(retryAfter * 1000);
              continue;
            } else {
              throw new Error(`Groq API rate limit: ${errorMessage}. Intenta de nuevo más tarde.`);
            }
          }

          // Otros errores
          throw new Error(`Groq API error: ${response.status} - ${errorText}`);
        }

        return await response.json();
      } catch (error: any) {
        // Si es el último intento, lanzar el error
        if (attempt === retries - 1) {
          throw error;
        }
        
        // Si es un error de red, esperar un poco antes de reintentar
        if (error.message && !error.message.includes('rate limit')) {
          console.log(`[Groq] Error en intento ${attempt + 1}/${retries}. Reintentando...`);
          await this.sleep(2000 * (attempt + 1)); // Backoff exponencial
        }
      }
    }

    throw new Error('Error inesperado en Groq API');
  }

  /**
   * Extrae el tiempo de espera del mensaje de error
   * Soporta formatos: "try again in 12.015s" o "try again in 48m12.672s"
   */
  private extractRetryAfter(message: string): number | null {
    if (!message) return null;
    
    // Formato: "try again in 48m12.672s" (minutos y segundos)
    const matchMinutes = message.match(/try again in (?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
    if (matchMinutes) {
      const minutes = parseInt(matchMinutes[1] || '0', 10);
      const seconds = parseFloat(matchMinutes[2] || '0');
      return Math.ceil(minutes * 60 + seconds);
    }
    
    // Formato: "try again in 12.015s" (solo segundos)
    const matchSeconds = message.match(/try again in ([\d.]+)s/i);
    /* istanbul ignore next -- inalcanzable: matchMinutes ya captura el formato "...s"; matchSeconds nunca resulta truthy si matchMinutes falló */
    if (matchSeconds) {
      return Math.ceil(parseFloat(matchSeconds[1]));
    }
    
    return null;
  }

  /**
   * Espera un tiempo determinado
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// Re-exportar tipos para compatibilidad
import type { LLMToolCall } from './llm-client';
export type { LLMMessage as GroqMessage, LLMTool as GroqTool, LLMResponse as GroqResponse };
export type { LLMToolCall as GroqToolCall };

