import POS from '../POS';

describe('globals/POS', () => {
  it('config básica', () => {
    expect(POS.slug).toBe('pos');
    expect(POS.label).toBe('Punto de Venta');
    expect(POS.fields[0].name).toBe('dummy');
  });

  const cases: Array<[string | undefined, boolean]> = [
    ['admins', true],
    ['vendedores', true],
    ['users', false],
    [undefined, false],
  ];

  it.each(cases)('read/update para collection=%s => %s', (collection, expected) => {
    const user = collection ? { collection } : undefined;
    const args = { req: { user } } as any;
    expect(POS.access!.read!(args)).toBe(expected);
    expect(POS.access!.update!(args)).toBe(expected);
  });
});
