// Tests de los clientes LLM (openai/together/groq/gemini): happy path + errores.
// Mockeamos global.fetch para no salir a la red.

import { OpenAIClient } from '../openai-client';
import { TogetherClient } from '../together-client';
import { GroqClient } from '../groq-client';
import { GeminiClient } from '../gemini-client';
import type { LLMMessage } from '../llm-client';

const messages: LLMMessage[] = [{ role: 'user', content: 'hola' }];

const okResponse = {
  id: 'resp-1',
  choices: [{ index: 0, message: { role: 'assistant', content: 'respuesta' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
};

function mockFetchOk(json: any) {
  (global as any).fetch = jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => json,
    text: async () => JSON.stringify(json),
  });
}

function mockFetchError(status: number, text: string) {
  (global as any).fetch = jest.fn().mockResolvedValue({
    ok: false,
    status,
    json: async () => JSON.parse(text),
    text: async () => text,
  });
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('OpenAIClient / TogetherClient / GroqClient (formato OpenAI)', () => {
  const cases: Array<[string, any]> = [
    ['OpenAI', new OpenAIClient('key', 'gpt-4o-mini')],
    ['Together', new TogetherClient('key', 'model-x')],
    ['Groq', new GroqClient('key', 'mixtral-8x7b-32768')],
  ];

  it.each(cases)('%s: happy path devuelve la respuesta', async (_name, client) => {
    mockFetchOk(okResponse);
    const res = await client.chat(messages, undefined, 0.5, 1);
    expect(res.choices[0].message.content).toBe('respuesta');
    expect((global as any).fetch).toHaveBeenCalledTimes(1);
    // Verifica que arma bien el body
    const body = JSON.parse((global as any).fetch.mock.calls[0][1].body);
    expect(body.messages).toEqual(messages);
    expect(body.temperature).toBe(0.5);
  });

  it.each(cases)('%s: incluye tools cuando se pasan', async (_name, client) => {
    mockFetchOk(okResponse);
    const tools = [{ type: 'function', function: { name: 'f', description: 'd', parameters: { type: 'object', properties: {} } } }] as any;
    await client.chat(messages, tools, 0.7, 1);
    const body = JSON.parse((global as any).fetch.mock.calls[0][1].body);
    expect(body.tools).toEqual(tools);
    expect(body.tool_choice).toBe('auto');
  });

  it.each(cases)('%s: error HTTP lanza excepción', async (_name, client) => {
    mockFetchError(500, 'boom');
    await expect(client.chat(messages, undefined, 0.7, 1)).rejects.toThrow(/error/i);
  });

  it.each(cases)('%s: 429 sin reintentos disponibles lanza rate limit', async (_name, client) => {
    mockFetchError(429, JSON.stringify({ error: { message: 'rate limited' } }));
    await expect(client.chat(messages, undefined, 0.7, 1)).rejects.toThrow();
  });
});

describe('GroqClient casos específicos de rate limit', () => {
  it('límite diario (tokens per day) lanza error explicativo', async () => {
    mockFetchError(429, JSON.stringify({ error: { message: 'Limit reached: tokens per day (TPD)' } }));
    const client = new GroqClient('key');
    await expect(client.chat(messages, undefined, 0.7, 1)).rejects.toThrow(/diario/i);
  });

  it('límite por minuto sin reintentos lanza error de minuto', async () => {
    mockFetchError(429, JSON.stringify({ error: { message: 'tokens per minute (TPM), try again in 5s' } }));
    const client = new GroqClient('key');
    await expect(client.chat(messages, undefined, 0.7, 1)).rejects.toThrow(/minuto/i);
  });
});

describe('GeminiClient', () => {
  function mockGeminiFetch(modelsData: any, genData: any) {
    (global as any).fetch = jest.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes(':generateContent')) {
        return Promise.resolve({ ok: true, status: 200, json: async () => genData, text: async () => JSON.stringify(genData) });
      }
      // listado de modelos
      return Promise.resolve({ ok: true, status: 200, json: async () => modelsData, text: async () => JSON.stringify(modelsData) });
    });
  }

  const modelsData = {
    models: [
      { name: 'models/gemini-1.5-pro', supportedGenerationMethods: ['generateContent'] },
    ],
  };

  const genData = {
    modelVersion: 'gemini-1.5-pro',
    candidates: [
      {
        content: { parts: [{ text: 'hola desde gemini' }] },
        finishReason: 'STOP',
      },
    ],
    usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 4, totalTokenCount: 7 },
  };

  it('happy path: descubre modelo, llama generateContent y convierte respuesta', async () => {
    mockGeminiFetch(modelsData, genData);
    const client = new GeminiClient('key');
    const res = await client.chat(messages, undefined, 0.7, 1);
    expect(res.choices[0].message.content).toBe('hola desde gemini');
    expect(res.usage.total_tokens).toBe(7);
    // Se llamó a listar modelos + generateContent
    expect((global as any).fetch).toHaveBeenCalledTimes(2);
  });

  it('convierte tools y function calls en la respuesta', async () => {
    const genWithCall = {
      candidates: [
        {
          content: { parts: [{ functionCall: { name: 'getSalesSummary', args: { period: 'month' } } }] },
          finishReason: 'STOP',
        },
      ],
      usageMetadata: {},
    };
    mockGeminiFetch(modelsData, genWithCall);
    const tools = [
      {
        type: 'function',
        function: {
          name: 'getSalesSummary',
          description: 'd',
          parameters: { type: 'object', properties: { period: { type: 'string', required: true } } },
        },
      },
    ] as any;
    const client = new GeminiClient('key');
    const res = await client.chat(messages, tools, 0.7, 1);
    const calls = res.choices[0].message.tool_calls;
    expect(calls && calls[0].function.name).toBe('getSalesSummary');
    expect(JSON.parse(calls![0].function.arguments)).toEqual({ period: 'month' });
    // Body de generateContent debe incluir functionDeclarations
    const genCall = (global as any).fetch.mock.calls.find((c: any[]) => String(c[0]).includes('generateContent'));
    const body = JSON.parse(genCall[1].body);
    expect(body.tools[0].functionDeclarations[0].name).toBe('getSalesSummary');
    // 'required: true' se movió al array required
    expect(body.tools[0].functionDeclarations[0].parameters.required).toContain('period');
  });

  it('429 sin reintentos lanza rate limit', async () => {
    (global as any).fetch = jest.fn().mockImplementation((url: string) => {
      if (String(url).includes(':generateContent')) {
        return Promise.resolve({ ok: false, status: 429, json: async () => ({ error: { message: 'per minute' } }), text: async () => '{"error":{"message":"per minute"}}' });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => modelsData, text: async () => JSON.stringify(modelsData) });
    });
    const client = new GeminiClient('key');
    await expect(client.chat(messages, undefined, 0.7, 1)).rejects.toThrow(/rate limit/i);
  });

  it('findAvailableModel cae a fallback si el listado falla', async () => {
    (global as any).fetch = jest.fn().mockImplementation((url: string) => {
      if (String(url).includes(':generateContent')) {
        return Promise.resolve({ ok: true, status: 200, json: async () => genData, text: async () => '' });
      }
      return Promise.resolve({ ok: false, status: 500, json: async () => ({}), text: async () => 'fail' });
    });
    const client = new GeminiClient('key');
    const res = await client.chat(messages, undefined, 0.7, 1);
    expect(res.choices[0].message.content).toBe('hola desde gemini');
  });

  it('usa el primer modelo gemini disponible cuando no hay uno preferido', async () => {
    const modelsAlt = { models: [{ name: 'models/gemini-2.5-custom', supportedGenerationMethods: ['generateContent'] }] };
    mockGeminiFetch(modelsAlt, genData);
    const client = new GeminiClient('key');
    const res = await client.chat(messages, undefined, 0.7, 1);
    expect(res.choices[0].message.content).toBe('hola desde gemini');
  });

  it('findAvailableModel lanza y cae a fallback cuando ningún modelo soporta generateContent', async () => {
    const modelsBad = { models: [{ name: 'models/text-bison', supportedGenerationMethods: ['generateText'] }] };
    mockGeminiFetch(modelsBad, genData);
    const client = new GeminiClient('key');
    const res = await client.chat(messages, undefined, 0.7, 1);
    expect(res.choices[0].message.content).toBe('hola desde gemini');
  });

  it('convierte mensajes system y tool al formato de Gemini', async () => {
    mockGeminiFetch(modelsData, genData);
    const client = new GeminiClient('key');
    const msgs = [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'u' },
      { role: 'assistant', content: 'a' },
      { role: 'tool', content: 'resultado', tool_call_id: 'x' },
    ] as any;
    await client.chat(msgs, undefined, 0.7, 1);
    const genCall = (global as any).fetch.mock.calls.find((c: any[]) => String(c[0]).includes('generateContent'));
    const body = JSON.parse(genCall[1].body);
    expect(body.contents.some((c: any) => c.parts[0].text.includes('[Sistema]'))).toBe(true);
    expect(body.contents.some((c: any) => c.parts[0].text.includes('[Resultado de herramienta]'))).toBe(true);
  });

  it('errorText no-JSON en respuesta de error se maneja sin romper el parseo', async () => {
    (global as any).fetch = jest.fn().mockImplementation((url: string) => {
      if (String(url).includes(':generateContent')) {
        return Promise.resolve({ ok: false, status: 500, json: async () => { throw new Error('no json'); }, text: async () => '<html>error</html>' });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => modelsData, text: async () => JSON.stringify(modelsData) });
    });
    const client = new GeminiClient('key');
    await expect(client.chat(messages, undefined, 0.7, 1)).rejects.toThrow(/Gemini API error/i);
  });

  it('429 límite diario lanza error explicativo sin reintentos', async () => {
    (global as any).fetch = jest.fn().mockImplementation((url: string) => {
      if (String(url).includes(':generateContent')) {
        const msg = { error: { message: 'daily quota exceeded' } };
        return Promise.resolve({ ok: false, status: 429, json: async () => msg, text: async () => JSON.stringify(msg) });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => modelsData, text: async () => JSON.stringify(modelsData) });
    });
    const client = new GeminiClient('key');
    await expect(client.chat(messages, undefined, 0.7, 1)).rejects.toThrow(/rate limit/i);
  });

  it('429 límite desconocido usa el tiempo por defecto', async () => {
    (global as any).fetch = jest.fn().mockImplementation((url: string) => {
      if (String(url).includes(':generateContent')) {
        const msg = { error: { message: 'too many requests' } };
        return Promise.resolve({ ok: false, status: 429, json: async () => msg, text: async () => JSON.stringify(msg) });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => modelsData, text: async () => JSON.stringify(modelsData) });
    });
    const client = new GeminiClient('key');
    await expect(client.chat(messages, undefined, 0.7, 1)).rejects.toThrow(/rate limit/i);
  });

  it('404 en generateContent busca modelo alternativo y reintenta', async () => {
    let gen = 0;
    (global as any).fetch = jest.fn().mockImplementation((url: string) => {
      if (String(url).includes(':generateContent')) {
        gen++;
        if (gen === 1) return Promise.resolve({ ok: false, status: 404, json: async () => ({}), text: async () => 'not found' });
        return Promise.resolve({ ok: true, status: 200, json: async () => genData, text: async () => '' });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => modelsData, text: async () => JSON.stringify(modelsData) });
    });
    const client = new GeminiClient('key');
    const res = await client.chat(messages, undefined, 0.7, 3);
    expect(res.choices[0].message.content).toBe('hola desde gemini');
  });

  it('si todos los intentos son 404 lanza el error inesperado final', async () => {
    (global as any).fetch = jest.fn().mockImplementation((url: string) => {
      if (String(url).includes(':generateContent')) {
        return Promise.resolve({ ok: false, status: 404, json: async () => ({}), text: async () => 'not found' });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => modelsData, text: async () => JSON.stringify(modelsData) });
    });
    const client = new GeminiClient('key');
    await expect(client.chat(messages, undefined, 0.7, 2)).rejects.toThrow(/inesperado/i);
  });

  it('429 con reintento disponible espera y reintenta (fake timers)', async () => {
    jest.useFakeTimers();
    let gen = 0;
    (global as any).fetch = jest.fn().mockImplementation((url: string) => {
      if (String(url).includes(':generateContent')) {
        gen++;
        if (gen === 1) {
          const msg = { error: { message: 'rate limit per minute, retry after 1 seconds' } };
          return Promise.resolve({ ok: false, status: 429, json: async () => msg, text: async () => JSON.stringify(msg) });
        }
        return Promise.resolve({ ok: true, status: 200, json: async () => genData, text: async () => '' });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => modelsData, text: async () => JSON.stringify(modelsData) });
    });
    const client = new GeminiClient('key');
    const promise = client.chat(messages, undefined, 0.7, 5);
    await jest.runAllTimersAsync();
    const res = await promise;
    expect(res.choices[0].message.content).toBe('hola desde gemini');
    jest.useRealTimers();
  });

  it('error de red en generateContent reintenta con backoff (fake timers)', async () => {
    jest.useFakeTimers();
    let gen = 0;
    (global as any).fetch = jest.fn().mockImplementation((url: string) => {
      if (String(url).includes(':generateContent')) {
        gen++;
        if (gen === 1) return Promise.reject(new Error('network down'));
        return Promise.resolve({ ok: true, status: 200, json: async () => genData, text: async () => '' });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => modelsData, text: async () => JSON.stringify(modelsData) });
    });
    const client = new GeminiClient('key');
    const promise = client.chat(messages, undefined, 0.7, 3);
    await jest.runAllTimersAsync();
    const res = await promise;
    expect(res.choices[0].message.content).toBe('hola desde gemini');
    jest.useRealTimers();
  });

  it('aplica throttling entre peticiones consecutivas (fake timers)', async () => {
    jest.useFakeTimers();
    mockGeminiFetch(modelsData, genData);
    const client = new GeminiClient('key');
    const p1 = client.chat(messages, undefined, 0.7, 1);
    await jest.runAllTimersAsync();
    await p1;
    const p2 = client.chat(messages, undefined, 0.7, 1);
    await jest.runAllTimersAsync();
    const res = await p2;
    expect(res.choices[0].message.content).toBe('hola desde gemini');
    jest.useRealTimers();
  });

  // Ejercita cada formato de extractRetryAfter vía 429 con retries=1 (lanza sin dormir)
  const gem429 = (body: string) => {
    (global as any).fetch = jest.fn().mockImplementation((url: string) => {
      if (String(url).includes(':generateContent')) {
        return Promise.resolve({ ok: false, status: 429, json: async () => JSON.parse(body || '{}'), text: async () => body });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => modelsData, text: async () => JSON.stringify(modelsData) });
    });
  };

  it.each([
    ['cuerpo vacío', ''],
    ['"retry after 1 minute"', JSON.stringify({ error: { message: 'please retry after 1 minute' } })],
    ['"retry after 1 hour"', JSON.stringify({ error: { message: 'please retry after 1 hour' } })],
    ['"60 seconds"', JSON.stringify({ error: { message: 'wait 60 seconds please' } })],
    ['"1 minute"', JSON.stringify({ error: { message: 'wait 1 minute please' } })],
  ])('extractRetryAfter formato %s lanza tras agotar reintentos', async (_label, body) => {
    gem429(body as string);
    const client = new GeminiClient('key');
    await expect(client.chat(messages, undefined, 0.7, 1)).rejects.toThrow(/rate limit/i);
  });
});

describe('OpenAI/Together/Groq: rutas de reintento (fake timers)', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  const makers: Array<[string, () => any]> = [
    ['OpenAI', () => new OpenAIClient('key')],
    ['Together', () => new TogetherClient('key')],
    ['Groq', () => new GroqClient('key')],
  ];

  it.each(makers)('%s: 429 con reintento disponible reintenta y responde', async (_name, make) => {
    jest.useFakeTimers();
    let i = 0;
    (global as any).fetch = jest.fn().mockImplementation(() => {
      i++;
      if (i === 1) {
        const msg = { error: { message: 'rate limited' } };
        return Promise.resolve({ ok: false, status: 429, json: async () => msg, text: async () => JSON.stringify(msg) });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => okResponse, text: async () => JSON.stringify(okResponse) });
    });
    const client = make();
    const promise = client.chat(messages, undefined, 0.7, 3);
    await jest.runAllTimersAsync();
    const res = await promise;
    expect(res.choices[0].message.content).toBe('respuesta');
    expect((global as any).fetch).toHaveBeenCalledTimes(2);
    jest.useRealTimers();
  });

  it.each(makers)('%s: error de red reintenta con backoff', async (_name, make) => {
    jest.useFakeTimers();
    let i = 0;
    (global as any).fetch = jest.fn().mockImplementation(() => {
      i++;
      if (i === 1) return Promise.reject(new Error('network fail'));
      return Promise.resolve({ ok: true, status: 200, json: async () => okResponse, text: async () => JSON.stringify(okResponse) });
    });
    const client = make();
    const promise = client.chat(messages, undefined, 0.7, 3);
    await jest.runAllTimersAsync();
    const res = await promise;
    expect(res.choices[0].message.content).toBe('respuesta');
    jest.useRealTimers();
  });

  it('Groq: límite por minuto con reintento disponible espera y reintenta', async () => {
    jest.useFakeTimers();
    let i = 0;
    (global as any).fetch = jest.fn().mockImplementation(() => {
      i++;
      if (i === 1) {
        const msg = { error: { message: 'tokens per minute (TPM), try again in 2s' } };
        return Promise.resolve({ ok: false, status: 429, json: async () => msg, text: async () => JSON.stringify(msg) });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => okResponse, text: async () => JSON.stringify(okResponse) });
    });
    const client = new GroqClient('key');
    const promise = client.chat(messages, undefined, 0.7, 3);
    await jest.runAllTimersAsync();
    const res = await promise;
    expect(res.choices[0].message.content).toBe('respuesta');
    jest.useRealTimers();
  });

  it.each(makers)('%s: con retries=0 lanza el error inesperado (loop sale por condición)', async (_name, make) => {
    (global as any).fetch = jest.fn();
    const client = make();
    await expect(client.chat(messages, undefined, 0.7, 0)).rejects.toThrow(/inesperado/i);
    expect((global as any).fetch).not.toHaveBeenCalled();
  });

  it.each(makers)('%s: 429 con cuerpo vacío usa retryAfter por defecto (extractRetryAfter mensaje vacío)', async (_name, make) => {
    (global as any).fetch = jest.fn().mockResolvedValue({ ok: false, status: 429, text: async () => '', json: async () => ({}) });
    const client = make();
    await expect(client.chat(messages, undefined, 0.7, 1)).rejects.toThrow();
  });

  it('Groq: extractRetryAfter parsea formato "48m12s" (minutos y segundos)', async () => {
    jest.useFakeTimers();
    let i = 0;
    (global as any).fetch = jest.fn().mockImplementation(() => {
      i++;
      if (i === 1) {
        const msg = { error: { message: 'tokens per minute (TPM), try again in 1m2s' } };
        return Promise.resolve({ ok: false, status: 429, json: async () => msg, text: async () => JSON.stringify(msg) });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => okResponse, text: async () => JSON.stringify(okResponse) });
    });
    const client = new GroqClient('key');
    const promise = client.chat(messages, undefined, 0.7, 3);
    await jest.runAllTimersAsync();
    const res = await promise;
    expect(res.choices[0].message.content).toBe('respuesta');
    jest.useRealTimers();
  });
});
