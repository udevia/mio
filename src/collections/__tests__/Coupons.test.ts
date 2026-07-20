import Coupons from '../Coupons';
import { getHook } from '../../__tests__/helpers';

describe('Coupons beforeChange — autogeneración de código de referido', () => {
  const beforeChange = getHook(Coupons, 'beforeChange');

  it('genera código REF- al crear un cupón referral sin código', async () => {
    const data = await beforeChange({ data: { type: 'referral' }, operation: 'create' });
    expect(data.code).toMatch(/^REF-/);
  });

  it('respeta el código provisto en cupón referral', async () => {
    const data = await beforeChange({
      data: { type: 'referral', code: 'MICODIGO' },
      operation: 'create',
    });
    expect(data.code).toBe('MICODIGO');
  });

  it('no genera código para tipos no-referral', async () => {
    const data = await beforeChange({ data: { type: 'percentage' }, operation: 'create' });
    expect(data.code).toBeUndefined();
  });

  it('no genera código en updates', async () => {
    const data = await beforeChange({ data: { type: 'referral' }, operation: 'update' });
    expect(data.code).toBeUndefined();
  });
});

describe('Coupons access', () => {
  const { access } = Coupons;
  it('read público, escritura requiere permiso de ventas', async () => {
    expect(await access.read({ req: {} })).toBe(true);
    expect(await access.create({ req: { user: { collection: 'admins', role: { permissions: { sales: { create: true } } } } } })).toBe(true);
    expect(await access.create({ req: { user: null } })).toBe(false);
    expect(await access.update({ req: { user: { collection: 'admins', role: { permissions: { sales: { update: true } } } } } })).toBe(true);
    expect(await access.delete({ req: { user: null } })).toBe(false);
  });
});
