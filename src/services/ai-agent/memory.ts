/**
 * Servicio de memoria persistente para el agente conversacional
 * Almacena y recupera conversaciones por usuario en MongoDB
 */

import payload from 'payload';

export interface ConversationMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: Date;
  toolsUsed?: string[];
  metadata?: any;
}

export interface ConversationContext {
  lastQueries?: Array<{ query: string; timestamp: Date }>;
  lastPeriod?: string;
  lastFilters?: any;
  preferences?: any;
  userName?: string; // Nombre del usuario guardado
}

export interface ConversationMemory {
  userId: string;
  sessionId?: string;
  messages: ConversationMessage[];
  context: ConversationContext;
  summary?: string;
  messageCount: number;
  isActive: boolean;
}

/**
 * Obtiene o crea una conversación activa para un usuario
 */
export async function getOrCreateConversation(
  userId: string,
  sessionId?: string
): Promise<ConversationMemory> {
  try {
    // Buscar conversación activa del usuario
    const existing = await payload.find({
      collection: 'agent-conversations',
      where: {
        and: [
          { userId: { equals: userId } },
          { isActive: { equals: true } },
        ],
      },
      limit: 1,
      sort: '-updatedAt',
    });

    if (existing.docs.length > 0) {
      const doc = existing.docs[0];
      return {
        userId: doc.userId as string,
        sessionId: doc.sessionId as string | undefined,
        messages: (doc.messages || []).map((msg: any) => ({
          role: msg.role,
          content: msg.content,
          timestamp: new Date(msg.timestamp),
          toolsUsed: msg.toolsUsed?.map((t: any) => t.tool) || [],
          metadata: msg.metadata,
        })),
        context: {
          lastQueries: (doc.context?.lastQueries || []).map((q: any) => ({
            query: q.query,
            timestamp: new Date(q.timestamp),
          })),
          lastPeriod: doc.context?.lastPeriod,
          lastFilters: doc.context?.lastFilters,
          preferences: doc.context?.preferences,
        },
        summary: doc.summary as string | undefined,
        messageCount: doc.messageCount as number || 0,
        isActive: doc.isActive as boolean || true,
      };
    }

    // Crear nueva conversación
    const newConversation = await payload.create({
      collection: 'agent-conversations',
      data: {
        userId,
        sessionId: sessionId || `session-${Date.now()}`,
        messages: [],
        context: {},
        messageCount: 0,
        isActive: true,
      },
    });

    return {
      userId: newConversation.userId as string,
      sessionId: newConversation.sessionId as string | undefined,
      messages: [],
      context: {},
      messageCount: 0,
      isActive: true,
    };
  } catch (error: any) {
    console.error('[Memory] Error al obtener/crear conversación:', error);
    // Retornar conversación vacía en caso de error
    return {
      userId,
      sessionId: sessionId || `session-${Date.now()}`,
      messages: [],
      context: {},
      messageCount: 0,
      isActive: true,
    };
  }
}

/**
 * Guarda un mensaje en la conversación del usuario
 */
export async function saveMessage(
  userId: string,
  message: ConversationMessage,
  toolsUsed?: string[],
  metadata?: any
): Promise<void> {
  try {
    // Obtener conversación activa
    const conversation = await getOrCreateConversation(userId);

    // Actualizar mensajes
    const updatedMessages = [
      ...conversation.messages,
      {
        ...message,
        toolsUsed: toolsUsed || [],
        metadata: metadata || {},
      },
    ];

    // Actualizar contexto si hay información relevante
    const updatedContext = { ...conversation.context };
    if (message.role === 'user') {
      if (!updatedContext.lastQueries) {
        updatedContext.lastQueries = [];
      }
      updatedContext.lastQueries.push({
        query: message.content,
        timestamp: message.timestamp,
      });
      // Mantener solo las últimas 10 consultas
      if (updatedContext.lastQueries.length > 10) {
        updatedContext.lastQueries = updatedContext.lastQueries.slice(-10);
      }
    }

    // Buscar el documento para actualizarlo
    const existing = await payload.find({
      collection: 'agent-conversations',
      where: {
        and: [
          { userId: { equals: userId } },
          { isActive: { equals: true } },
        ],
      },
      limit: 1,
    });

    if (existing.docs.length > 0) {
      const docId = existing.docs[0].id;
      await payload.update({
        collection: 'agent-conversations',
        id: docId,
        data: {
          messages: updatedMessages.map((msg) => ({
            role: msg.role,
            content: msg.content,
            timestamp: msg.timestamp.toISOString(),
            toolsUsed: msg.toolsUsed?.map((tool) => ({ tool })) || [],
            metadata: msg.metadata,
          })),
          context: updatedContext,
          messageCount: updatedMessages.length,
          updatedAt: new Date().toISOString(),
        },
      });
    } else {
      // Crear nueva conversación si no existe
      await payload.create({
        collection: 'agent-conversations',
        data: {
          userId,
          sessionId: conversation.sessionId,
          messages: updatedMessages.map((msg) => ({
            role: msg.role,
            content: msg.content,
            timestamp: msg.timestamp.toISOString(),
            toolsUsed: msg.toolsUsed?.map((tool) => ({ tool })) || [],
            metadata: msg.metadata,
          })),
          context: updatedContext,
          messageCount: updatedMessages.length,
          isActive: true,
        },
      });
    }
  } catch (error: any) {
    console.error('[Memory] Error al guardar mensaje:', error);
    // No lanzar error para no interrumpir el flujo
  }
}

/**
 * Obtiene el historial de conversación del usuario (últimos N mensajes)
 */
export async function getConversationHistory(
  userId: string,
  limit: number = 20
): Promise<ConversationMessage[]> {
  try {
    const conversation = await getOrCreateConversation(userId);
    
    // Retornar últimos N mensajes
    return conversation.messages.slice(-limit);
  } catch (error: any) {
    console.error('[Memory] Error al obtener historial:', error);
    return [];
  }
}

/**
 * Obtiene el contexto de la conversación del usuario
 */
export async function getConversationContext(
  userId: string
): Promise<ConversationContext> {
  try {
    const conversation = await getOrCreateConversation(userId);
    return conversation.context;
  } catch (error: any) {
    console.error('[Memory] Error al obtener contexto:', error);
    return {};
  }
}

/**
 * Actualiza el contexto de la conversación
 */
export async function updateConversationContext(
  userId: string,
  contextUpdates: Partial<ConversationContext>
): Promise<void> {
  try {
    const existing = await payload.find({
      collection: 'agent-conversations',
      where: {
        and: [
          { userId: { equals: userId } },
          { isActive: { equals: true } },
        ],
      },
      limit: 1,
    });

    if (existing.docs.length > 0) {
      const docId = existing.docs[0].id;
      const currentContext = existing.docs[0].context || {};
      
      await payload.update({
        collection: 'agent-conversations',
        id: docId,
        data: {
          context: {
            ...currentContext,
            ...contextUpdates,
          },
        },
      });
    }
  } catch (error: any) {
    console.error('[Memory] Error al actualizar contexto:', error);
  }
}

/**
 * Reinicia la conversación del usuario (marca como inactiva y crea nueva)
 */
export async function resetConversation(userId: string): Promise<void> {
  try {
    // Marcar todas las conversaciones activas como inactivas
    const existing = await payload.find({
      collection: 'agent-conversations',
      where: {
        and: [
          { userId: { equals: userId } },
          { isActive: { equals: true } },
        ],
      },
    });

    for (const doc of existing.docs) {
      await payload.update({
        collection: 'agent-conversations',
        id: doc.id,
        data: {
          isActive: false,
        },
      });
    }
  } catch (error: any) {
    console.error('[Memory] Error al reiniciar conversación:', error);
  }
}

/**
 * Obtiene todas las conversaciones del usuario (historial completo)
 */
export async function getAllUserConversations(
  userId: string,
  limit: number = 10
): Promise<ConversationMemory[]> {
  try {
    const result = await payload.find({
      collection: 'agent-conversations',
      where: {
        userId: { equals: userId },
      },
      limit,
      sort: '-updatedAt',
    });

    return result.docs.map((doc) => ({
      userId: doc.userId as string,
      sessionId: doc.sessionId as string | undefined,
      messages: (doc.messages || []).map((msg: any) => ({
        role: msg.role,
        content: msg.content,
        timestamp: new Date(msg.timestamp),
        toolsUsed: msg.toolsUsed?.map((t: any) => t.tool) || [],
        metadata: msg.metadata,
      })),
      context: {
        lastQueries: (doc.context?.lastQueries || []).map((q: any) => ({
          query: q.query,
          timestamp: new Date(q.timestamp),
        })),
        lastPeriod: doc.context?.lastPeriod,
        lastFilters: doc.context?.lastFilters,
        preferences: doc.context?.preferences,
      },
      summary: doc.summary as string | undefined,
      messageCount: doc.messageCount as number || 0,
      isActive: doc.isActive as boolean || false,
    }));
  } catch (error: any) {
    console.error('[Memory] Error al obtener todas las conversaciones:', error);
    return [];
  }
}

