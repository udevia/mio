import CxC from '../CxC';

const a = async (fn: any, user: any) => fn({ req: { user } });
const SA = { collection: 'admins', role: { isSuperAdmin: true } };

describe('CxC', () => {
  it('slug', () => expect(CxC.slug).toBe('cxc'));

  it('read: requiere usuario; admin(ventas) y no-admin obtienen el filtro', async () => {
    expect(await a(CxC.access!.read!, undefined)).toBe(false);
    const clean = [
      { status: { not_equals: 'cancelled' } },
      { totalAmount: { greater_than: 0 } },
    ];
    expect(((await a(CxC.access!.read!, SA)) as any).and).toEqual(clean);
    expect(((await a(CxC.access!.read!, { collection: 'supervisores' })) as any).and).toEqual(clean);
  });

  it('create siempre false (solo webhook)', async () => {
    expect(await a(CxC.access!.create!, SA)).toBe(false);
  });

  it('update/delete solo admins', async () => {
    expect(await a(CxC.access!.update!, undefined)).toBe(false);
    expect(await a(CxC.access!.update!, SA)).toBe(true);
    expect(await a(CxC.access!.update!, { collection: 'vendedores' })).toBe(false);
    expect(await a(CxC.access!.delete!, undefined)).toBe(false);
    expect(await a(CxC.access!.delete!, SA)).toBe(true);
  });
});
