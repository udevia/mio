// Tests del servicio de memoria persistente. payload está stubeado por jest.config;
// aquí reasignamos sus métodos con jest.fn() para controlar respuestas.

import payload from 'payload';
import {
  getOrCreateConversation,
  saveMessage,
  getConversationHistory,
  getConversationContext,
  updateConversationContext,
  resetConversation,
  getAllUserConversations,
} from '../memory';

const p = payload as any;

function existingDoc(overrides: any = {}) {
  return {
    id: 'conv1',
    userId: 'u1',
    sessionId: 's1',
    isActive: true,
    messageCount: 2,
    summary: 'resumen',
    messages: [
      { role: 'user', content: 'hola', timestamp: '2024-01-01T00:00:00.000Z', toolsUsed: [{ tool: 'getSalesSummary' }] },
      { role: 'assistant', content: 'buenas', timestamp: '2024-01-01T00:00:01.000Z' },
    ],
    context: {
      lastQueries: [{ query: 'ventas', timestamp: '2024-01-01T00:00:00.000Z' }],
      lastPeriod: 'enero',
      userName: 'Ana',
    },
    ...overrides,
  };
}

beforeEach(() => {
  p.find = jest.fn().mockResolvedValue({ docs: [] });
  p.create = jest.fn().mockResolvedValue({ userId: 'u1', sessionId: 's-new' });
  p.update = jest.fn().mockResolvedValue({});
});

describe('getOrCreateConversation', () => {
  it('devuelve conversación existente mapeada', async () => {
    p.find = jest.fn().mockResolvedValue({ docs: [existingDoc()] });
    const conv = await getOrCreateConversation('u1');
    expect(conv.userId).toBe('u1');
    expect(conv.messages).toHaveLength(2);
    expect(conv.messages[0].toolsUsed).toEqual(['getSalesSummary']);
    expect(conv.messages[0].timestamp).toBeInstanceOf(Date);
    expect(conv.context.lastPeriod).toBe('enero');
    expect(p.find).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'agent-conversations' })
    );
  });

  it('crea una nueva cuando no existe', async () => {
    const conv = await getOrCreateConversation('u1', 'sess');
    expect(p.create).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'agent-conversations', data: expect.objectContaining({ userId: 'u1' }) })
    );
    expect(conv.messages).toEqual([]);
  });

  it('ante error devuelve conversación vacía', async () => {
    p.find = jest.fn().mockRejectedValue(new Error('db down'));
    const conv = await getOrCreateConversation('u1');
    expect(conv.messages).toEqual([]);
    expect(conv.isActive).toBe(true);
  });
});

describe('saveMessage', () => {
  it('actualiza documento existente agregando el mensaje', async () => {
    p.find = jest.fn().mockResolvedValue({ docs: [existingDoc()] });
    await saveMessage('u1', { role: 'user', content: 'nueva consulta', timestamp: new Date() }, ['getKPIs']);
    expect(p.update).toHaveBeenCalledTimes(1);
    const arg = p.update.mock.calls[0][0];
    expect(arg.collection).toBe('agent-conversations');
    expect(arg.data.messages.length).toBe(3);
    // La última query se agrega al contexto
    expect(arg.data.context.lastQueries.length).toBeGreaterThan(0);
  });

  it('recorta lastQueries a las últimas 10 cuando se supera el límite', async () => {
    const lastQueries = Array.from({ length: 10 }, (_, i) => ({
      query: `q${i}`,
      timestamp: '2024-01-01T00:00:00.000Z',
    }));
    p.find = jest.fn().mockResolvedValue({ docs: [existingDoc({ context: { lastQueries } })] });
    await saveMessage('u1', { role: 'user', content: 'nueva', timestamp: new Date() });
    const arg = p.update.mock.calls[0][0];
    expect(arg.data.context.lastQueries.length).toBe(10);
    // La más antigua fue descartada; la nueva quedó al final
    expect(arg.data.context.lastQueries[9].query).toBe('nueva');
  });

  it('crea documento si no existe', async () => {
    // getOrCreateConversation -> find vacío -> create; luego find vacío otra vez -> create
    await saveMessage('u1', { role: 'assistant', content: 'ok', timestamp: new Date() });
    expect(p.create).toHaveBeenCalled();
  });

  it('no lanza aunque payload falle', async () => {
    p.find = jest.fn().mockRejectedValue(new Error('x'));
    await expect(saveMessage('u1', { role: 'user', content: 'a', timestamp: new Date() })).resolves.toBeUndefined();
  });
});

describe('getConversationHistory / getConversationContext', () => {
  it('history devuelve últimos N mensajes', async () => {
    p.find = jest.fn().mockResolvedValue({ docs: [existingDoc()] });
    const hist = await getConversationHistory('u1', 1);
    expect(hist).toHaveLength(1);
    expect(hist[0].role).toBe('assistant');
  });

  it('context devuelve el contexto', async () => {
    p.find = jest.fn().mockResolvedValue({ docs: [existingDoc()] });
    const ctx = await getConversationContext('u1');
    expect(ctx.lastPeriod).toBe('enero');
  });
});

describe('updateConversationContext', () => {
  it('fusiona contexto existente con updates', async () => {
    p.find = jest.fn().mockResolvedValue({ docs: [existingDoc()] });
    await updateConversationContext('u1', { userName: 'Beto' });
    const arg = p.update.mock.calls[0][0];
    expect(arg.data.context.userName).toBe('Beto');
    expect(arg.data.context.lastPeriod).toBe('enero');
  });

  it('no hace nada si no hay conversación', async () => {
    p.find = jest.fn().mockResolvedValue({ docs: [] });
    await updateConversationContext('u1', { userName: 'x' });
    expect(p.update).not.toHaveBeenCalled();
  });

  it('no lanza aunque payload falle', async () => {
    p.find = jest.fn().mockRejectedValue(new Error('db down'));
    await expect(updateConversationContext('u1', { userName: 'x' })).resolves.toBeUndefined();
  });
});

describe('resetConversation', () => {
  it('marca todas las activas como inactivas', async () => {
    p.find = jest.fn().mockResolvedValue({ docs: [{ id: 'a' }, { id: 'b' }] });
    await resetConversation('u1');
    expect(p.update).toHaveBeenCalledTimes(2);
    expect(p.update.mock.calls[0][0].data.isActive).toBe(false);
  });

  it('no lanza aunque payload falle', async () => {
    p.find = jest.fn().mockRejectedValue(new Error('db down'));
    await expect(resetConversation('u1')).resolves.toBeUndefined();
  });
});

describe('getAllUserConversations', () => {
  it('mapea todas las conversaciones del usuario', async () => {
    p.find = jest.fn().mockResolvedValue({ docs: [existingDoc(), existingDoc({ id: 'conv2', isActive: false })] });
    const all = await getAllUserConversations('u1', 5);
    expect(all).toHaveLength(2);
    expect(all[0].context.lastQueries?.[0].query).toBe('ventas');
  });

  it('ante error devuelve []', async () => {
    p.find = jest.fn().mockRejectedValue(new Error('x'));
    expect(await getAllUserConversations('u1')).toEqual([]);
  });
});
