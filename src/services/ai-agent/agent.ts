/**
 * Agente conversacional de IA para análisis de datos del negocio
 * Soporta múltiples proveedores: OpenAI, Together AI, Groq
 */

import { LLMClient, LLMMessage, LLMToolCall } from './llm-client';
import { agentTools, SYSTEM_PROMPT } from './tools';
import { queryFunctions } from './queries';
import { GroqClient } from './groq-client';
import { OpenAIClient } from './openai-client';
import { TogetherClient } from './together-client';
import { GeminiClient } from './gemini-client';
import {
  getOrCreateConversation,
  saveMessage,
  getConversationHistory,
  getConversationContext,
  updateConversationContext,
  resetConversation as resetPersistentConversation,
  ConversationMessage,
} from './memory';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface AgentResponse {
  response: string;
  toolsUsed?: string[];
  error?: string;
}

export class BusinessAgent {
  private client: LLMClient;
  private conversationHistory: LLMMessage[] = [];
  private maxHistoryLength = 20; // Mantener últimos 20 mensajes
  private provider: string;
  private userId: string;
  private loadedFromMemory: boolean = false;

  constructor(apiKey: string, provider: string = 'openai', userId?: string) {
    this.userId = userId || 'default';
    // Seleccionar proveedor según configuración
    // Opciones: 'gemini', 'openai', 'together', 'groq'
    this.provider = provider.toLowerCase();
    
    switch (this.provider) {
      case 'gemini':
        // Google Gemini: mejor relación precio/calidad
        // Modelos disponibles: gemini-pro (estable), gemini-1.5-pro, gemini-1.5-flash
        // Usamos gemini-pro por defecto ya que es el más estable y disponible
        this.client = new GeminiClient(apiKey, process.env.GEMINI_MODEL || 'gemini-pro');
        console.log('[Agent] Usando Google Gemini como proveedor de IA');
        break;
      
      case 'openai':
        // OpenAI: gpt-4o-mini (rápido y económico) o gpt-4o (mejor calidad)
        this.client = new OpenAIClient(apiKey, process.env.OPENAI_MODEL || 'gpt-4o-mini');
        console.log('[Agent] Usando OpenAI como proveedor de IA');
        break;
      
      case 'together':
        // Together AI: límites muy generosos
        this.client = new TogetherClient(apiKey, process.env.TOGETHER_MODEL || 'meta-llama/Llama-3-70b-chat-hf');
        console.log('[Agent] Usando Together AI como proveedor de IA');
        break;
      
      case 'groq':
      default:
        // Groq: fallback (límites más restrictivos)
        this.client = new GroqClient(apiKey, 'mixtral-8x7b-32768');
        console.log('[Agent] Usando Groq como proveedor de IA');
        break;
    }
    
    // Inicializar con el prompt del sistema
    this.conversationHistory = [
      {
        role: 'system',
        content: SYSTEM_PROMPT,
      },
    ];
  }

  /**
   * Carga el historial desde la memoria persistente
   */
  async loadFromMemory(): Promise<void> {
    if (this.loadedFromMemory) return;
    
    try {
      const history = await getConversationHistory(this.userId, this.maxHistoryLength);
      const context = await getConversationContext(this.userId);

      // Convertir mensajes de memoria a formato LLM
      const historyMessages: LLMMessage[] = history.map((msg) => ({
        role: msg.role,
        content: msg.content,
      }));

      // Determinar si es un usuario nuevo (primera conversación)
      const isNewUser = history.length === 0 || history.filter(m => m.role === 'assistant').length === 0;

      // Agregar contexto al system prompt si existe
      let systemPrompt = SYSTEM_PROMPT;
      
      // Si es usuario nuevo, agregar instrucción especial para presentarse y preguntar el nombre
      if (isNewUser) {
        systemPrompt += `\n\nINSTRUCCIONES ESPECIALES PARA USUARIO NUEVO:
- Este es un usuario nuevo (primera conversación)
- Debes presentarte como "Loany" de manera amigable
- Debes preguntarle su nombre de forma natural y amigable, por ejemplo: "¡Hola! Soy Loany, tu asistente de análisis de datos. ¿Cómo te llamas?"
- Espera a que el usuario te diga su nombre antes de continuar con otras consultas
- Una vez que te diga su nombre, guárdalo en tu memoria y úsalo en tus respuestas futuras`;
      } else {
        // Si no es nuevo, usar el nombre del usuario si está guardado
        if (context.userName) {
          systemPrompt += `\n\nEl nombre del usuario es: ${context.userName}. Úsalo en tus respuestas para personalizar la experiencia.`;
        }
      }
      
      if (context.lastQueries && context.lastQueries.length > 0) {
        const recentQueries = context.lastQueries.slice(-3).map((q) => q.query).join(', ');
        systemPrompt += `\n\nContexto de conversaciones previas: El usuario ha consultado recientemente sobre: ${recentQueries}.`;
      }
      if (context.lastPeriod) {
        systemPrompt += `\nÚltimo período consultado: ${context.lastPeriod}.`;
      }

      this.conversationHistory = [
        {
          role: 'system',
          content: systemPrompt,
        },
        ...historyMessages,
      ];

      this.loadedFromMemory = true;
      console.log(`[Agent] Historial cargado desde memoria: ${history.length} mensajes`);
      if (isNewUser) {
        console.log(`[Agent] Usuario nuevo detectado - Loany se presentará y preguntará el nombre`);
      }
    } catch (error: any) {
      console.error('[Agent] Error al cargar desde memoria:', error);
      // Continuar sin historial si hay error
    }
  }

  /**
   * Procesa un mensaje del usuario y genera una respuesta
   */
  async chat(userMessage: string): Promise<AgentResponse> {
    const toolsUsed: string[] = [];

    try {
      // Cargar historial desde memoria si no se ha cargado
      await this.loadFromMemory();

      // Guardar mensaje del usuario en memoria persistente
      await saveMessage(
        this.userId,
        {
          role: 'user',
          content: userMessage,
          timestamp: new Date(),
        },
        undefined,
        {}
      );

      // Agregar mensaje del usuario al historial
      this.conversationHistory.push({
        role: 'user',
        content: userMessage,
      } as LLMMessage);

      // Llamar a Groq con las herramientas (con manejo de rate limiting)
      let response = await this.client.chat(
        this.conversationHistory,
        agentTools,
        0.7,
        3 // 3 reintentos con manejo de rate limiting
      );

      let assistantMessage = response.choices[0].message;

      // Procesar tool calls si los hay
      while (assistantMessage.tool_calls && assistantMessage.tool_calls.length > 0) {
        // Agregar la respuesta del asistente con los tool calls
        this.conversationHistory.push(assistantMessage);

        // Ejecutar cada herramienta
        for (const toolCall of assistantMessage.tool_calls) {
          const functionName = toolCall.function.name;
          
          // Parsear argumentos de forma segura
          let functionArgs: any = {};
          try {
            if (toolCall.function.arguments) {
              functionArgs = JSON.parse(toolCall.function.arguments);
            }
          } catch (parseError: any) {
            console.error(`[Agent] Error parseando argumentos de ${functionName}:`, parseError.message);
            console.error(`[Agent] Argumentos recibidos:`, toolCall.function.arguments);
            functionArgs = {};
          }
          
          toolsUsed.push(functionName);
          console.log(`[Agent] Ejecutando: ${functionName}`, functionArgs);

          let result: any;
          try {
            const func = queryFunctions[functionName];
            if (func) {
              // Ejecutar la función con los argumentos
              result = await func(functionArgs);
              console.log(`[Agent] Resultado de ${functionName}:`, JSON.stringify(result).substring(0, 200));
            } else {
              console.error(`[Agent] Función ${functionName} no encontrada en queryFunctions`);
              result = { error: `Función ${functionName} no encontrada` };
            }
          } catch (error: any) {
            console.error(`[Agent] Error ejecutando ${functionName}:`, error);
            console.error(`[Agent] Stack trace:`, error.stack);
            result = { 
              error: error.message || 'Error desconocido',
              details: error.stack?.substring(0, 500)
            };
          }

          // Agregar resultado de la herramienta al historial
          this.conversationHistory.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: JSON.stringify(result, null, 2),
          });
        }

        // Continuar la conversación para que el modelo procese los resultados
        // Limitar intentos para evitar loops infinitos
        try {
          response = await this.client.chat(
            this.conversationHistory,
            agentTools,
            0.7,
            3 // 3 reintentos con manejo de rate limiting
          );
          assistantMessage = response.choices[0].message;
        } catch (chatError: any) {
          console.error('[Agent] Error en segunda llamada a Groq:', chatError.message);
          // Si hay error, devolver un mensaje de error pero con el contenido que tengamos
          // Intentar extraer un mensaje útil del error
          if (chatError.message.includes('tool_use_failed')) {
            assistantMessage = {
              role: 'assistant',
              content: 'Hubo un problema al procesar la consulta. Por favor, reformula tu pregunta de manera más específica.',
            };
          } else {
            throw chatError; // Re-lanzar otros errores
          }
          break;
        }
      }

      // Agregar respuesta final al historial
      this.conversationHistory.push({
        role: 'assistant',
        content: assistantMessage.content,
      });

      // Guardar respuesta del asistente en memoria persistente
      await saveMessage(
        this.userId,
        {
          role: 'assistant',
          content: assistantMessage.content,
          timestamp: new Date(),
        },
        toolsUsed.length > 0 ? toolsUsed : undefined,
        {
          toolsUsed: toolsUsed,
        }
      );

      // Detectar si el usuario está proporcionando su nombre
      const context = await getConversationContext(this.userId);
      if (!context.userName) {
        // Patrones comunes para detectar nombres en el mensaje
        const namePatterns = [
          /(?:me llamo|mi nombre es|soy|me dicen|puedes llamarme)\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)*)/i,
          /(?:llámame|llámame|mi nombre)\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)*)/i,
          /^([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)*)$/i, // Si el mensaje completo es solo un nombre
        ];
        
        for (const pattern of namePatterns) {
          const match = userMessage.match(pattern);
          if (match && match[1]) {
            const userName = match[1].trim();
            // Validar que no sea una pregunta común (evitar falsos positivos)
            const commonWords = ['cuánto', 'cuántos', 'cuántas', 'cuál', 'cuáles', 'cómo', 'dónde', 'cuando', 'por qué', 'qué', 'hola', 'buenos', 'buenas'];
            if (!commonWords.some(word => userName.toLowerCase().includes(word)) && userName.length > 2) {
              await updateConversationContext(this.userId, {
                userName: userName,
              });
              console.log(`[Agent] Nombre del usuario guardado: ${userName}`);
              break;
            }
          }
        }
      }

      // Actualizar contexto si hay información relevante
      // (por ejemplo, si se consultó un período específico)
      const periodMatch = userMessage.match(/(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|mes|semana|año|2024|2023)/i);
      if (periodMatch) {
        await updateConversationContext(this.userId, {
          lastPeriod: periodMatch[0],
        });
      }

      // Limpiar historial si es muy largo (mantener system prompt + últimos N mensajes)
      this.trimHistory();

      return {
        response: assistantMessage.content,
        toolsUsed: toolsUsed.length > 0 ? toolsUsed : undefined,
      };
    } catch (error: any) {
      console.error('[Agent] Error:', error);
      return {
        response: 'Lo siento, hubo un error al procesar tu solicitud. Por favor intenta de nuevo.',
        error: error.message,
      };
    }
  }

  /**
   * Reinicia la conversación (tanto en memoria como persistente)
   */
  async resetConversation(): Promise<void> {
    // Reiniciar en memoria persistente
    await resetPersistentConversation(this.userId);
    
    // Reiniciar en memoria local
    this.conversationHistory = [
      {
        role: 'system',
        content: SYSTEM_PROMPT,
      } as LLMMessage,
    ];
    this.loadedFromMemory = false;
  }

  /**
   * Obtiene el historial de conversación (sin el system prompt)
   */
  getHistory(): ChatMessage[] {
    return this.conversationHistory
      .filter(msg => msg.role === 'user' || msg.role === 'assistant')
      .filter(msg => msg.content) // Filtrar mensajes sin contenido (tool calls)
      .map(msg => ({
        role: msg.role as 'user' | 'assistant',
        content: msg.content,
      }));
  }

  /**
   * Mantiene el historial en un tamaño manejable
   */
  private trimHistory(): void {
    // Siempre mantener el system prompt
    if (this.conversationHistory.length > this.maxHistoryLength + 1) {
      const systemPrompt = this.conversationHistory[0];
      const recentMessages = this.conversationHistory.slice(-this.maxHistoryLength);
      this.conversationHistory = [systemPrompt, ...recentMessages];
    }
  }
}

// Almacén de sesiones de agentes (por usuario)
const agentSessions: Map<string, BusinessAgent> = new Map();

/**
 * Obtiene o crea una sesión de agente para un usuario
 */
export function getAgentSession(userId: string, apiKey: string, provider: string = 'gemini'): BusinessAgent {
  const sessionKey = `${userId}-${provider}`;
  let agent = agentSessions.get(sessionKey);
  if (!agent) {
    agent = new BusinessAgent(apiKey, provider, userId);
    agentSessions.set(sessionKey, agent);
  }
  return agent;
}

/**
 * Elimina la sesión de un usuario
 */
export function clearAgentSession(userId: string, provider: string = 'gemini'): void {
  const sessionKey = `${userId}-${provider}`;
  agentSessions.delete(sessionKey);
}

