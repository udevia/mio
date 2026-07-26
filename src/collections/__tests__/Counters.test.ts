import Counters from '../Counters';

describe('Counters — colección de contadores', () => {
  const acc = Counters.access as any;

  it('no permite create ni update por API (solo el sistema vía Model crudo)', () => {
    expect(acc.create()).toBe(false);
    expect(acc.update()).toBe(false);
  });

  it('read y delete son access functions (gateadas por rol)', () => {
    expect(typeof acc.read).toBe('function');
    expect(typeof acc.delete).toBe('function');
  });

  it('está oculta del menú y tiene los campos name/seq', () => {
    expect(Counters.admin?.hidden).toBe(true);
    const names = (Counters.fields as any[]).map((f) => f.name);
    expect(names).toEqual(expect.arrayContaining(['name', 'seq']));
  });
});
