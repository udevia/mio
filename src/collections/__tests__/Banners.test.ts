import Banners from '../Banners';
import { makeMockPayload } from '../../__tests__/helpers';

describe('Banners endpoint /click/:id', () => {
  const handler = Banners.endpoints[0].handler;

  const makeRes = () => {
    const res: any = { status: jest.fn(() => res), send: jest.fn(() => res) };
    return res;
  };

  it('incrementa clicks del banner encontrado', async () => {
    const payload = makeMockPayload({
      findByID: jest.fn().mockResolvedValue({ id: 'b1', clicks: 4 }),
    });
    const res = makeRes();
    await handler({ params: { id: 'b1' }, payload }, res);
    expect(payload.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { clicks: 5 } })
    );
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('responde 404 si el banner no existe', async () => {
    const payload = makeMockPayload({ findByID: jest.fn().mockResolvedValue(null) });
    const res = makeRes();
    await handler({ params: { id: 'x' }, payload }, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('responde 500 ante error de BD', async () => {
    const payload = makeMockPayload({
      findByID: jest.fn().mockRejectedValue(new Error('boom')),
    });
    const res = makeRes();
    await handler({ params: { id: 'b1' }, payload }, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});

describe('Banners config', () => {
  it('read público (storefront) y campos base', async () => {
    expect(await Banners.access.read({} as any)).toBe(true);
    const names = Banners.fields.map((f: any) => f.name).filter(Boolean);
    expect(names).toEqual(expect.arrayContaining(['title', 'linkType', 'isActive', 'clicks']));
  });

  it('condiciones de enlace interno/externo', () => {
    const internal: any = Banners.fields.find((f: any) => f.name === 'internalLink');
    const external: any = Banners.fields.find((f: any) => f.name === 'externalLink');
    expect(internal.admin.condition({ linkType: 'internal' })).toBe(true);
    expect(external.admin.condition({ linkType: 'external' })).toBe(true);
    expect(external.admin.condition({ linkType: 'internal' })).toBe(false);
  });
});
