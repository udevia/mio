import Settings from '../Settings';
import { findField } from '../../__tests__/helpers';

describe('Settings', () => {
  it('slug', () => expect(Settings.slug).toBe('settings'));

  const a = async (fn: any, user: any) => fn({ req: { user } });

  it('read siempre true (frontend público)', async () => {
    expect(await a(Settings.access!.read!, undefined)).toBe(true);
  });

  it('write solo admins', async () => {
    for (const fn of [Settings.access!.update!, Settings.access!.create!, Settings.access!.delete!]) {
      expect(await a(fn, undefined)).toBe(false);
      expect(await a(fn, { collection: 'vendedores' })).toBe(false);
      expect(await a(fn, { collection: 'admins', role: { isSuperAdmin: true } })).toBe(true);
    }
  });

  it('hidden depende de showAdmin', () => {
    const hidden = Settings.admin!.hidden as any;
    expect(hidden({ user: { collection: 'admins', role: { menuVisibility: { showAdmin: false } } } })).toBe(true);
    expect(hidden({ user: { collection: 'admins', role: { menuVisibility: { showAdmin: true } } } })).toBe(false);
  });

  it('condition de donationText según enableDonation', () => {
    const cond = findField(Settings, 'donationText').admin.condition as any;
    expect(cond({ shipping: { enableDonation: true } })).toBe(true);
    expect(cond({ shipping: { enableDonation: false } })).toBe(false);
    expect(cond(undefined)).toBeFalsy();
  });
});
