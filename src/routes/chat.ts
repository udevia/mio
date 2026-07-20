/**
 * Rutas del agente conversacional de IA
 * Solo accesible para administradores autenticados
 */

import express from 'express';
import payload from 'payload';
import { getAgentSession, clearAgentSession } from '../services/ai-agent/agent';
import { resetConversation, getAllUserConversations } from '../services/ai-agent/memory';

const router = express.Router();

// El router se monta en onInit, DESPUÉS del middleware de auth de Payload,
// así que req.user ya viene poblado con la firma del JWT verificada.
// (Antes decodificaba el JWT sin verificar la firma → cualquier token falsificado
// con un id de admin válido pasaba.)
const requireAdmin = (
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) => {
  const user = (req as any).user;
  if (!user || user.collection !== 'admins') {
    return res
      .status(401)
      .json({ error: 'No autorizado - Debes estar autenticado como administrador' });
  }
  return next();
};

/**
 * POST /api/chat
 * Envía un mensaje al agente y obtiene una respuesta
 */
router.post('/', requireAdmin, async (req, res) => {
  try {
    const { message } = req.body;
    const user = (req as any).user;

    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'Se requiere un mensaje' });
    }

    if (message.length > 2000) {
      return res.status(400).json({ error: 'El mensaje es demasiado largo (máximo 2000 caracteres)' });
    }

    // Obtener proveedor de IA desde variables de entorno (default: gemini)
    const aiProvider = (process.env.AI_PROVIDER || 'gemini').toLowerCase();
    
    // Obtener API key según el proveedor seleccionado
    let apiKey: string | undefined;
    switch (aiProvider) {
      case 'gemini':
        apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey) {
          return res.status(500).json({ 
            error: 'El agente de IA no está configurado',
            details: 'Falta la variable de entorno GEMINI_API_KEY' 
          });
        }
        break;
      
      case 'openai':
        apiKey = process.env.OPENAI_API_KEY;
        if (!apiKey) {
          return res.status(500).json({ 
            error: 'El agente de IA no está configurado',
            details: 'Falta la variable de entorno OPENAI_API_KEY' 
          });
        }
        break;
      
      case 'together':
        apiKey = process.env.TOGETHER_API_KEY;
        if (!apiKey) {
          return res.status(500).json({ 
            error: 'El agente de IA no está configurado',
            details: 'Falta la variable de entorno TOGETHER_API_KEY' 
          });
        }
        break;
      
      case 'groq':
      default:
        apiKey = process.env.GROQ_API_KEY;
        if (!apiKey) {
          return res.status(500).json({ 
            error: 'El agente de IA no está configurado',
            details: 'Falta la variable de entorno GROQ_API_KEY' 
          });
        }
        break;
    }

    // Obtener ID único del usuario para la sesión del agente
    // CRÍTICO: Usar siempre el ID único del admin, nunca email u otro identificador
    let userId: string;
    
    // Asegurarse de que tenemos el ID del admin
    if (!user.id) {
      console.error('[Chat] Error: Usuario sin ID', { email: (user as any).email });
      return res.status(500).json({ error: 'Error: No se pudo identificar al usuario' });
    }
    
    // Usar siempre el ID del admin como identificador único
    // Esto garantiza que cada admin tenga su propia conversación separada
    userId = String(user.id);
    
    console.log(`[Chat] Usuario identificado: ID=${userId}, Email=${(user as any).email || 'N/A'}`);
    
    const agent = getAgentSession(userId, apiKey, aiProvider);

    console.log(`[Chat] Usuario ${userId} envió: "${message.substring(0, 50)}..."`);

    // Procesar mensaje
    const result = await agent.chat(message);

    console.log(`[Chat] Respuesta generada. Tools usados: ${result.toolsUsed?.join(', ') || 'ninguno'}`);

    return res.json({
      success: true,
      response: result.response,
      toolsUsed: result.toolsUsed,
    });
  } catch (error: any) {
    console.error('[Chat Error]:', error);
    return res.status(500).json({ 
      error: 'Error al procesar el mensaje',
      details: error.message 
    });
  }
});

/**
 * GET /api/chat/history
 * Obtiene el historial de la conversación actual
 */
router.get('/history', requireAdmin, async (req, res) => {
  try {
    const user = (req as any).user;
    const groqApiKey = process.env.GROQ_API_KEY;

    if (!groqApiKey) {
      return res.json({ history: [] });
    }

    // Usar siempre el ID único del admin
    if (!user.id) {
      console.error('[Chat History] Error: Usuario sin ID', { email: (user as any).email });
      return res.status(500).json({ error: 'Error: No se pudo identificar al usuario' });
    }
    
    const userId = String(user.id);
    const aiProvider = (process.env.AI_PROVIDER || 'gemini').toLowerCase();
    let apiKey: string | undefined;
    
    switch (aiProvider) {
      case 'gemini':
        apiKey = process.env.GEMINI_API_KEY;
        break;
      case 'openai':
        apiKey = process.env.OPENAI_API_KEY;
        break;
      case 'together':
        apiKey = process.env.TOGETHER_API_KEY;
        break;
      case 'groq':
      default:
        apiKey = process.env.GROQ_API_KEY;
        break;
    }
    
    if (!apiKey) {
      return res.json({ history: [] });
    }
    
    const agent = getAgentSession(userId, apiKey, aiProvider);
    
    return res.json({
      success: true,
      history: agent.getHistory(),
    });
  } catch (error: any) {
    console.error('[Chat History Error]:', error);
    return res.status(500).json({ error: 'Error al obtener historial' });
  }
});

/**
 * POST /api/chat/reset
 * Reinicia la conversación (borra el historial persistente y en memoria)
 */
router.post('/reset', requireAdmin, async (req, res) => {
  try {
    const user = (req as any).user;
    
    // Usar siempre el ID único del admin
    if (!user.id) {
      console.error('[Chat Reset] Error: Usuario sin ID', { email: (user as any).email });
      return res.status(500).json({ error: 'Error: No se pudo identificar al usuario' });
    }
    
    const userId = String(user.id);
    
    const aiProvider = (process.env.AI_PROVIDER || 'gemini').toLowerCase();
    
    // Reiniciar en memoria persistente
    await resetConversation(userId);
    
    // Reiniciar en memoria local
    const agent = getAgentSession(userId, '', aiProvider);
    await agent.resetConversation();
    
    clearAgentSession(userId, aiProvider);

    return res.json({
      success: true,
      message: 'Conversación reiniciada',
    });
  } catch (error: any) {
    console.error('[Chat Reset Error]:', error);
    return res.status(500).json({ error: 'Error al reiniciar conversación' });
  }
});

/**
 * GET /api/chat/conversations
 * Obtiene todas las conversaciones del usuario
 */
router.get('/conversations', requireAdmin, async (req, res) => {
  try {
    const user = (req as any).user;
    
    // Usar siempre el ID único del admin
    if (!user.id) {
      console.error('[Chat Conversations] Error: Usuario sin ID', { email: (user as any).email });
      return res.status(500).json({ error: 'Error: No se pudo identificar al usuario' });
    }
    
    const userId = String(user.id);

    const conversations = await getAllUserConversations(userId, 10);

    return res.json({
      success: true,
      conversations: conversations.map((conv) => ({
        sessionId: conv.sessionId,
        messageCount: conv.messageCount,
        isActive: conv.isActive,
        summary: conv.summary,
        lastMessage: conv.messages[conv.messages.length - 1]?.content,
        updatedAt: conv.messages[conv.messages.length - 1]?.timestamp,
      })),
    });
  } catch (error: any) {
    console.error('[Chat Conversations Error]:', error);
    return res.status(500).json({ error: 'Error al obtener conversaciones' });
  }
});

/**
 * GET /api/chat/status
 * Verifica si el agente está configurado y disponible
 */
router.get('/status', async (req, res) => {
  const aiProvider = (process.env.AI_PROVIDER || 'gemini').toLowerCase();
  let apiKey: string | undefined;
  let model: string = 'unknown';
  
  switch (aiProvider) {
    case 'gemini':
      apiKey = process.env.GEMINI_API_KEY;
      model = process.env.GEMINI_MODEL || 'gemini-pro';
      break;
    case 'openai':
      apiKey = process.env.OPENAI_API_KEY;
      model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
      break;
    case 'together':
      apiKey = process.env.TOGETHER_API_KEY;
      model = process.env.TOGETHER_MODEL || 'meta-llama/Llama-3-70b-chat-hf';
      break;
    case 'groq':
    default:
      apiKey = process.env.GROQ_API_KEY;
      model = 'mixtral-8x7b-32768';
      break;
  }
  
  return res.json({
    configured: !!apiKey,
    provider: aiProvider,
    model: model,
  });
});

export default router;
