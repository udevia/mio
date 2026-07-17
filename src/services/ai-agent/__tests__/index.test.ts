// Cobertura de las reexportaciones del barrel index.ts (y del módulo de tipos llm-client).

import * as agentIndex from '../index';
import * as llm from '../llm-client';

describe('index barrel', () => {
  it('reexporta las APIs públicas', () => {
    expect(typeof agentIndex.GroqClient).toBe('function');
    expect(Array.isArray(agentIndex.agentTools)).toBe(true);
    expect(typeof agentIndex.SYSTEM_PROMPT).toBe('string');
    expect(typeof agentIndex.queryFunctions).toBe('object');
    expect(typeof agentIndex.BusinessAgent).toBe('function');
    expect(typeof agentIndex.getAgentSession).toBe('function');
    expect(typeof agentIndex.clearAgentSession).toBe('function');
  });

  it('llm-client se importa (solo tipos, sin runtime)', () => {
    expect(llm).toBeDefined();
  });
});
