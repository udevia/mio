import SellerBackups from '../SellerBackups';
import { getHook } from '../../__tests__/helpers';

const a = (fn: any, user: any) => fn({ req: { user } });

describe('SellerBackups', () => {
  it('slug', () => expect(SellerBackups.slug).toBe('seller-backups'));

  it('read: admin true, vendedor filtra por su id, resto false', () => {
    expect(a(SellerBackups.access!.read!, { collection: 'admins' })).toBe(true);
    expect(a(SellerBackups.access!.read!, { collection: 'vendedores', id: 'v1' })).toEqual({ vendedor: { equals: 'v1' } });
    expect(a(SellerBackups.access!.read!, undefined)).toBe(false);
  });

  it('create: admin y vendedor sí, resto no', () => {
    expect(a(SellerBackups.access!.create!, { collection: 'admins' })).toBe(true);
    expect(a(SellerBackups.access!.create!, { collection: 'vendedores', id: 'v1' })).toBe(true);
    expect(a(SellerBackups.access!.create!, { collection: 'users' })).toBe(false);
  });

  it('update: vendedor filtra por su id', () => {
    expect(a(SellerBackups.access!.update!, { collection: 'admins' })).toBe(true);
    expect(a(SellerBackups.access!.update!, { collection: 'vendedores', id: 'v1' })).toEqual({ vendedor: { equals: 'v1' } });
    expect(a(SellerBackups.access!.update!, undefined)).toBe(false);
  });

  it('delete: solo admins', () => {
    expect(a(SellerBackups.access!.delete!, { collection: 'admins' })).toBe(true);
    expect(a(SellerBackups.access!.delete!, { collection: 'vendedores', id: 'v1' })).toBe(false);
  });

  it('beforeChange fuerza vendedor=req.user.id al crear como vendedor', () => {
    const hook = getHook(SellerBackups, 'beforeChange');
    const data = hook({ data: { vendedor: 'otro' }, operation: 'create', req: { user: { collection: 'vendedores', id: 'v1' } } });
    expect(data.vendedor).toBe('v1');
    // admin no lo sobreescribe
    const data2 = hook({ data: { vendedor: 'x' }, operation: 'create', req: { user: { collection: 'admins', id: 'a1' } } });
    expect(data2.vendedor).toBe('x');
  });
});
