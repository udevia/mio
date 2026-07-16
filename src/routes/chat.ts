/**
 * Rutas del agente conversacional de IA
 * Solo accesible para administradores autenticados
 */

import express from 'express';
import payload from 'payload';
import { getAgentSession, clearAgentSession } from '../services/ai-agent/agent';
import { resetConversation, getAllUserConversations } from '../services/ai-agent/memory';

const router = express.Router();

// Middleware simplificado: Si hay cookie de sesión de Payload, permitir acceso
// Similar a como funciona en import-products.ts
const requireAdmin = async (
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) => {
  try {
    let user = null;
    
    // Verificar si hay cookie de sesión de Payload (mismo método que import-products)
    // Payload usa cookies HTTP-only para autenticación en el admin
    if (req.headers.cookie) {
      console.log('[Chat Auth] Cookies recibidas:', req.headers.cookie.substring(0, 100) + '...');
      
      // Buscar cualquier cookie que contenga 'token' o 'payload'
      const hasPayloadCookie = req.headers.cookie.includes("payload-token") || 
                               req.headers.cookie.includes("token") ||
                               req.headers.cookie.includes("payload");
      
      if (hasPayloadCookie) {
        // Extraer el token JWT de la cookie para obtener el ID real del admin
        const tokenMatch = req.headers.cookie.match(/payload-token=([^;]+)/);
        if (tokenMatch) {
          try {
            const token = tokenMatch[1];
            const tokenParts = token.split('.');
            if (tokenParts.length === 3) {
              const payloadBase64 = tokenParts[1];
              const payloadJson = Buffer.from(payloadBase64, 'base64').toString('utf8');
              const tokenPayload = JSON.parse(payloadJson);
              
              if (tokenPayload.id) {
                // Obtener el admin real desde la base de datos usando el ID del token
                const admin = await payload.findByID({
                  collection: 'admins',
                  id: tokenPayload.id,
                });
                
                if (admin) {
                  user = admin;
                  console.log('[Chat Auth] Admin autenticado desde cookie:', (admin as any).email, 'ID:', admin.id);
                } else {
                  console.log('[Chat Auth] Admin no encontrado en BD con ID:', tokenPayload.id);
                }
              }
            }
          } catch (error) {
            console.error('[Chat Auth] Error al decodificar token de cookie:', error);
          }
        }
        
        if (!user) {
          console.log('[Chat Auth] Cookie de sesión encontrada pero no se pudo obtener el admin');
        }
      } else {
        console.log('[Chat Auth] No se encontró cookie de sesión de Payload');
      }
    } else {
      console.log('[Chat Auth] No hay cookies en la petición');
    }
    
    // También intentar desde header Authorization (JWT token)
    if (!user && req.headers.authorization) {
      const authHeader = req.headers.authorization;
      if (authHeader.startsWith('JWT ') || authHeader.startsWith('Bearer ')) {
        const token = authHeader.replace(/^(JWT |Bearer )/, '').trim();
        const tokenParts = token.split('.');
        if (tokenParts.length === 3) {
          try {
            const payloadBase64 = tokenParts[1];
            const payloadJson = Buffer.from(payloadBase64, 'base64').toString('utf8');
            const tokenPayload = JSON.parse(payloadJson);
            
            if (tokenPayload.id) {
              const admin = await payload.findByID({
                collection: 'admins',
                id: tokenPayload.id,
              });
              
              if (admin) {
                user = admin;
                console.log('[Chat Auth] Admin autenticado desde JWT:', (admin as any).email);
              }
            }
          } catch (error) {
            // Ignorar errores
          }
        }
      }
    }
    
    if (!user) {
      console.log('[Chat Auth] No se encontró sesión autenticada');
      console.log('[Chat Auth] Cookies:', req.headers.cookie || 'No hay cookies');
      console.log('[Chat Auth] Authorization header:', req.headers.authorization ? 'Presente' : 'Ausente');
      return res.status(401).json({ error: 'No autorizado - Debes estar autenticado como administrador' });
    }

    // Asignar usuario a la request
    (req as any).user = user;
    return next();
  } catch (error: any) {
    console.error('[Chat Auth Error]:', error);
    return res.status(500).json({ error: 'Error de autenticación' });
  }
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
