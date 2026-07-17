// Tests de definiciones de tools y SYSTEM_PROMPT (todo puro, sin IO).

import { agentTools, SYSTEM_PROMPT } from '../tools';
import { queryFunctions } from '../queries';

describe('agentTools', () => {
  it('es un array no vacío de funciones bien formadas', () => {
    expect(Array.isArray(agentTools)).toBe(true);
    expect(agentTools.length).toBeGreaterThan(10);
    for (const t of agentTools) {
      expect(t.type).toBe('function');
      expect(typeof t.function.name).toBe('string');
      expect(t.function.name.length).toBeGreaterThan(0);
      expect(typeof t.function.description).toBe('string');
      expect(t.function.parameters.type).toBe('object');
      expect(typeof t.function.parameters.properties).toBe('object');
    }
  });

  it('no tiene nombres de tool duplicados', () => {
    const names = agentTools.map((t) => t.function.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('cada tool tiene una queryFunction implementada', () => {
    for (const t of agentTools) {
      expect(typeof queryFunctions[t.function.name]).toBe('function');
    }
  });

  it('incluye herramientas clave del negocio', () => {
    const names = agentTools.map((t) => t.function.name);
    expect(names).toEqual(expect.arrayContaining(['getSalesSummary', 'searchProducts', 'getBusinessSummary']));
  });
});

describe('SYSTEM_PROMPT', () => {
  it('es un string con la identidad del agente', () => {
    expect(typeof SYSTEM_PROMPT).toBe('string');
    expect(SYSTEM_PROMPT.length).toBeGreaterThan(100);
    expect(SYSTEM_PROMPT).toMatch(/Loany/);
  });
});
