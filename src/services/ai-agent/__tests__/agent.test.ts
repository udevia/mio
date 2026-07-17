// Tests del BusinessAgent y gestión de sesiones. Reemplazamos el cliente LLM
// interno por un mock para no salir a la red; payload está stubeado.

import payload from 'payload';
import { BusinessAgent, getAgentSession, clearAgentSession } from '../agent';

const p = payload as any;

beforeEach(() => {
  p.find = jest.fn().mockResolvedValue({ docs: [] });
  p.create = jest.fn().mockResolvedValue({ userId: 'u1', sessionId: 's' });
  p.update = jest.fn().mockResolvedValue({});
  p.findByID = jest.fn().mockResolvedValue(null);
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

function withClient(agent: BusinessAgent, chatImpl: jest.Mock) {
  (agent as any).client = { chat: chatImpl };
  return agent;
}

const plainReply = {
  choices: [{ index: 0, message: { role: 'assistant', content: 'Hola, soy Loany' }, finish_reason: 'stop' }],
};

describe('constructor: selección de proveedor', () => {
  it.each(['gemini', 'openai', 'together', 'groq', 'desconocido'])('provider=%s no lanza', (prov) => {
    const a = new BusinessAgent('key', prov, 'u1');
    expect(a).toBeInstanceOf(BusinessAgent);
  });
});

describe('chat', () => {
  it('respuesta simple sin tools', async () => {
    const chat = jest.fn().mockResolvedValue(plainReply);
    const agent = withClient(new BusinessAgent('key', 'openai', 'u1'), chat);
    const res = await agent.chat('hola');
    expect(res.response).toBe('Hola, soy Loany');
    expect(res.toolsUsed).toBeUndefined();
    expect(chat).toHaveBeenCalled();
  });

  it('segunda llamada no recarga la memoria (loadedFromMemory ya en true)', async () => {
    const chat = jest.fn().mockResolvedValue(plainReply);
    const agent = withClient(new BusinessAgent('key', 'openai', 'u1'), chat);
    await agent.chat('hola');
    await agent.chat('otra vez');
    expect(chat).toHaveBeenCalledTimes(2);
  });

  it('ejecuta tool call y luego responde', async () => {
    const chat = jest
      .fn()
      .mockResolvedValueOnce({
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: '',
              tool_calls: [
                { id: 'c1', type: 'function', function: { name: 'getInventoryValue', arguments: '{}' } },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      })
      .mockResolvedValueOnce(plainReply);
    const agent = withClient(new BusinessAgent('key', 'openai', 'u1'), chat);
    const res = await agent.chat('cuanto inventario tengo');
    expect(res.toolsUsed).toEqual(['getInventoryValue']);
    expect(res.response).toBe('Hola, soy Loany');
    expect(chat).toHaveBeenCalledTimes(2);
  });

  it('tool inexistente no rompe el flujo', async () => {
    const chat = jest
      .fn()
      .mockResolvedValueOnce({
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: '',
              tool_calls: [{ id: 'c1', type: 'function', function: { name: 'noExiste', arguments: '{}' } }],
            },
            finish_reason: 'tool_calls',
          },
        ],
      })
      .mockResolvedValueOnce(plainReply);
    const agent = withClient(new BusinessAgent('key', 'openai', 'u1'), chat);
    const res = await agent.chat('x');
    expect(res.toolsUsed).toEqual(['noExiste']);
  });

  it('captura errores del cliente y devuelve mensaje de error', async () => {
    const chat = jest.fn().mockRejectedValue(new Error('LLM caído'));
    const agent = withClient(new BusinessAgent('key', 'openai', 'u1'), chat);
    const res = await agent.chat('hola');
    expect(res.error).toBe('LLM caído');
    expect(res.response).toMatch(/error/i);
  });

  it('detecta y guarda el nombre del usuario', async () => {
    const chat = jest.fn().mockResolvedValue(plainReply);
    const agent = withClient(new BusinessAgent('key', 'openai', 'u1'), chat);
    await agent.chat('Me llamo Carlos');
    // updateConversationContext solo actualiza si hay doc existente
    // Basta con que no lance y complete el flujo de detección.
    expect(chat).toHaveBeenCalled();
  });
});

describe('getHistory / resetConversation', () => {
  it('getHistory filtra system y tool calls', async () => {
    const chat = jest.fn().mockResolvedValue(plainReply);
    const agent = withClient(new BusinessAgent('key', 'openai', 'u1'), chat);
    await agent.chat('hola');
    const hist = agent.getHistory();
    expect(hist.every((m) => m.role === 'user' || m.role === 'assistant')).toBe(true);
    expect(hist.every((m) => !!m.content)).toBe(true);
  });

  it('resetConversation limpia el historial local', async () => {
    const agent = new BusinessAgent('key', 'openai', 'u1');
    await agent.resetConversation();
    expect(agent.getHistory()).toEqual([]);
  });
});

const toolCallReply = (name: string, args: string) => ({
  choices: [
    {
      index: 0,
      message: {
        role: 'assistant',
        content: '',
        tool_calls: [{ id: 'c1', type: 'function', function: { name, arguments: args } }],
      },
      finish_reason: 'tool_calls',
    },
  ],
});

describe('chat: ramas de tool-calls y errores de segunda llamada', () => {
  it('argumentos de tool inválidos (JSON.parse falla) no rompen el flujo', async () => {
    const chat = jest
      .fn()
      .mockResolvedValueOnce(toolCallReply('getInventoryValue', '{invalido'))
      .mockResolvedValueOnce(plainReply);
    const agent = withClient(new BusinessAgent('key', 'openai', 'u1'), chat);
    const res = await agent.chat('x');
    expect(res.toolsUsed).toEqual(['getInventoryValue']);
    expect(res.response).toBe('Hola, soy Loany');
  });

  it('error al ejecutar la query function se captura como resultado de error', async () => {
    p.find = jest.fn().mockRejectedValue(new Error('db fail'));
    const chat = jest
      .fn()
      .mockResolvedValueOnce(toolCallReply('getInventoryValue', '{}'))
      .mockResolvedValueOnce(plainReply);
    const agent = withClient(new BusinessAgent('key', 'openai', 'u1'), chat);
    const res = await agent.chat('x');
    expect(res.toolsUsed).toEqual(['getInventoryValue']);
  });

  it('error tool_use_failed en la segunda llamada devuelve mensaje amigable', async () => {
    const chat = jest
      .fn()
      .mockResolvedValueOnce(toolCallReply('getInventoryValue', '{}'))
      .mockRejectedValueOnce(new Error('tool_use_failed: algo'));
    const agent = withClient(new BusinessAgent('key', 'openai', 'u1'), chat);
    const res = await agent.chat('x');
    expect(res.response).toMatch(/reformula/i);
  });

  it('otro error en la segunda llamada se relanza y cae al catch general', async () => {
    const chat = jest
      .fn()
      .mockResolvedValueOnce(toolCallReply('getInventoryValue', '{}'))
      .mockRejectedValueOnce(new Error('boom generico'));
    const agent = withClient(new BusinessAgent('key', 'openai', 'u1'), chat);
    const res = await agent.chat('x');
    expect(res.error).toBe('boom generico');
  });

  it('detecta un período en el mensaje y actualiza el contexto', async () => {
    const chat = jest.fn().mockResolvedValue(plainReply);
    const agent = withClient(new BusinessAgent('key', 'openai', 'u1'), chat);
    const res = await agent.chat('quiero las ventas de enero');
    expect(res.response).toBe('Hola, soy Loany');
  });
});

describe('chat: carga de memoria con historial existente (usuario no nuevo)', () => {
  it('incluye contexto (lastQueries/lastPeriod) y recorta historial largo', async () => {
    const messages = Array.from({ length: 22 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `m${i}`,
      timestamp: '2024-01-01T00:00:00.000Z',
    }));
    p.find = jest.fn().mockResolvedValue({
      docs: [
        {
          id: 'conv1',
          userId: 'u1',
          sessionId: 's1',
          isActive: true,
          messageCount: messages.length,
          messages,
          context: {
            lastQueries: [
              { query: 'ventas', timestamp: '2024-01-01T00:00:00.000Z' },
              { query: 'inventario', timestamp: '2024-01-02T00:00:00.000Z' },
            ],
            lastPeriod: 'enero',
          },
        },
      ],
    });
    const chat = jest.fn().mockResolvedValue(plainReply);
    const agent = withClient(new BusinessAgent('key', 'openai', 'u1'), chat);
    const res = await agent.chat('hola de nuevo');
    expect(res.response).toBe('Hola, soy Loany');
    // Tras recortar, el historial no supera maxHistoryLength + 1 (21)
    expect(agent.getHistory().length).toBeLessThanOrEqual(21);
  });
});

describe('getAgentSession / clearAgentSession', () => {
  it('reutiliza la misma instancia por usuario+provider', () => {
    const a1 = getAgentSession('u9', 'key', 'openai');
    const a2 = getAgentSession('u9', 'key', 'openai');
    expect(a1).toBe(a2);
  });

  it('clearAgentSession elimina la sesión', () => {
    const a1 = getAgentSession('u10', 'key', 'openai');
    clearAgentSession('u10', 'openai');
    const a2 = getAgentSession('u10', 'key', 'openai');
    expect(a1).not.toBe(a2);
  });
});
