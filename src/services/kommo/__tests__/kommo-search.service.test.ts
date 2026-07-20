// payload está stubeado por jest.config (moduleNameMapper). Espiamos su .find.
import payload from 'payload';
import { searchProductsForKommo } from '../kommo-search.service';

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

const mockFind = (docs: any[]) =>
  jest.spyOn(payload, 'find').mockResolvedValue({ docs } as any);

describe('searchProductsForKommo', () => {
  it('arma el where con contains + published y limit 20', async () => {
    const spy = mockFind([]);
    await searchProductsForKommo('coca', 'Ana');

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'productos',
        limit: 20,
        where: {
          and: [{ name: { contains: 'coca' } }, { _status: { equals: 'published' } }],
        },
      })
    );
  });

  it('CASO B: con 1..5 resultados arma la lista de productos', async () => {
    mockFind([
      { name: 'Coca Cola', price: 10, slug: 'coca-cola' },
      { name: 'Coca Light', price: 12, slug: 'coca-light' },
    ]);

    const res = await searchProductsForKommo('coca', 'Ana');

    expect(res.success).toBe(true);
    expect(res.is_ambiguous).toBe(false);
    expect(res.reply).toContain('¡Claro Ana!');
    expect(res.reply).toContain('COCA COLA');
    expect(res.reply).toContain('$10');
    expect(res.reply).toContain('coca-cola');
  });

  it('CASO C: sin resultados responde que no encontró nada', async () => {
    mockFind([]);

    const res = await searchProductsForKommo('xyz', 'Ana');

    expect(res.success).toBe(false);
    expect(res.is_ambiguous).toBe(false);
    expect(res.reply).toContain('no encontré "xyz"');
  });

  it('captura errores de payload.find y devuelve mensaje de error interno', async () => {
    jest.spyOn(payload, 'find').mockRejectedValue(new Error('db down'));

    const res = await searchProductsForKommo('coca', 'Ana');

    expect(res).toEqual({ success: false, reply: 'Error interno al consultar stock.' });
  });
});
