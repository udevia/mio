/**
 * Cliente de OpenAI para el agente conversacional
 * Alternativa a Groq con mejores límites
 */

import { LLMClient, LLMMessage, LLMTool, LLMResponse } from './llm-client';

export class OpenAIClient implements LLMClient {
  private apiKey: string;
  private baseUrl = 'https://api.openai.com/v1';
  private model: string;

  constructor(apiKey: string, model: string = 'gpt-4o-mini') {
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
      max_tokens: 2048,
    };

    if (tools && tools.length > 0) {
      body.tools = tools;
      body.tool_choice = 'auto';
    }

    for (let attempt = 0; attempt < retries; attempt++) {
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
            const retryAfter = this.extractRetryAfter(errorMessage) || 15;
            
            if (attempt < retries - 1) {
              console.log(`[OpenAI] Rate limit alcanzado. Esperando ${retryAfter}s antes de reintentar (intento ${attempt + 1}/${retries})...`);
              await this.sleep(retryAfter * 1000);
              continue;
            } else {
              throw new Error(`OpenAI API rate limit: ${errorMessage}. Intenta de nuevo más tarde.`);
            }
          }

          // Otros errores
          throw new Error(`OpenAI API error: ${response.status} - ${errorText}`);
        }

        return await response.json();
      } catch (error: any) {
        if (attempt === retries - 1) {
          throw error;
        }
        
        if (error.message && !error.message.includes('rate limit')) {
          console.log(`[OpenAI] Error en intento ${attempt + 1}/${retries}. Reintentando...`);
          await this.sleep(2000 * (attempt + 1));
        }
      }
    }

    throw new Error('Error inesperado en OpenAI API');
  }

  private extractRetryAfter(message: string): number | null {
    if (!message) return null;
    const match = message.match(/retry after ([\d.]+)/i);
    return match ? Math.ceil(parseFloat(match[1])) : null;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

