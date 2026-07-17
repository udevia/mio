import CxC from '../CxC';

const a = (fn: any, user: any) => fn({ req: { user } });

describe('CxC', () => {
  it('slug', () => expect(CxC.slug).toBe('cxc'));

  it('read filtra anuladas y monto 0', () => {
    const q: any = (CxC.access!.read! as any)({ req: { user: undefined } });
    expect(q.and).toEqual([
      { status: { not_equals: 'cancelled' } },
      { totalAmount: { greater_than: 0 } },
    ]);
  });

  it('create siempre false (solo webhook)', () => {
    expect(a(CxC.access!.create!, { collection: 'admins' })).toBe(false);
  });

  it('update/delete solo admins', () => {
    expect(a(CxC.access!.update!, undefined)).toBe(false);
    expect(a(CxC.access!.update!, { collection: 'admins' })).toBe(true);
    expect(a(CxC.access!.update!, { collection: 'vendedores' })).toBe(false);
    expect(a(CxC.access!.delete!, undefined)).toBe(false);
    expect(a(CxC.access!.delete!, { collection: 'admins' })).toBe(true);
  });
});
