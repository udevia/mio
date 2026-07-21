import SellerBackups from '../SellerBackups';
import { getHook } from '../../__tests__/helpers';

const a = (fn: any, user: any) => fn({ req: { user } });

describe('SellerBackups', () => {
  it('slug', () => expect(SellerBackups.slug).toBe('seller-backups'));

  const ADM = { collection: 'admins', role: { isSuperAdmin: true } };

  it('read: admin(fuerza de ventas) true, vendedor filtra por su id, resto false', async () => {
    expect(await a(SellerBackups.access!.read!, ADM)).toBe(true);
    expect(await a(SellerBackups.access!.read!, { collection: 'vendedores', id: 'v1' })).toEqual({ vendedor: { equals: 'v1' } });
    expect(await a(SellerBackups.access!.read!, undefined)).toBe(false);
  });

  it('create: admin y vendedor sí, resto no', async () => {
    expect(await a(SellerBackups.access!.create!, ADM)).toBe(true);
    expect(await a(SellerBackups.access!.create!, { collection: 'vendedores', id: 'v1' })).toBe(true);
    expect(await a(SellerBackups.access!.create!, { collection: 'users' })).toBe(false);
  });

  it('update: admin true, vendedor filtra por su id', async () => {
    expect(await a(SellerBackups.access!.update!, ADM)).toBe(true);
    expect(await a(SellerBackups.access!.update!, { collection: 'vendedores', id: 'v1' })).toEqual({ vendedor: { equals: 'v1' } });
    expect(await a(SellerBackups.access!.update!, undefined)).toBe(false);
  });

  it('delete: admin con permiso, vendedor no', async () => {
    expect(await a(SellerBackups.access!.delete!, ADM)).toBe(true);
    expect(await a(SellerBackups.access!.delete!, { collection: 'vendedores', id: 'v1' })).toBe(false);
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
