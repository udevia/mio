import Supervisores from '../Supervisores';
import payload from 'payload';
import { getHook } from '../../__tests__/helpers';

beforeEach(() => {
  (payload as any).sendEmail = jest.fn();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('Supervisores', () => {
  it('slug', () => expect(Supervisores.slug).toBe('supervisores'));

  const a = (fn: any, user: any) => fn({ req: { user } });

  it('read/update: admin y propio supervisor sí, resto no', () => {
    expect(a(Supervisores.access!.read!, { collection: 'admins' })).toBe(true);
    expect(a(Supervisores.access!.read!, { collection: 'supervisores', id: 's1' })).toBe(true);
    expect(a(Supervisores.access!.read!, { collection: 'users' })).toBe(false);
    expect(a(Supervisores.access!.update!, { collection: 'supervisores', id: 's1' })).toBe(true);
    expect(a(Supervisores.access!.update!, undefined)).toBe(false);
  });

  it('create/delete solo admins', () => {
    expect(a(Supervisores.access!.create!, { collection: 'admins' })).toBe(true);
    expect(a(Supervisores.access!.create!, { collection: 'supervisores', id: 's1' })).toBe(false);
    expect(a(Supervisores.access!.delete!, { collection: 'admins' })).toBe(true);
    expect(a(Supervisores.access!.delete!, undefined)).toBe(false);
  });

  it('forgotPassword genera subject/HTML', () => {
    const fp = (Supervisores.auth as any).forgotPassword;
    const args = { req: {}, token: 't', user: { name: 'S' } };
    expect(fp.generateEmailSubject(args)).toContain('S');
    expect(typeof fp.generateEmailHTML(args)).toBe('string');
  });

  it('hidden depende de showAdmin', () => {
    const hidden = Supervisores.admin!.hidden as any;
    expect(hidden({ user: {} })).toBe(true);
    expect(hidden({ user: { menuConfig: { showAdmin: true } } })).toBe(false);
  });

  it('hooks: beforeChange devuelve data, afterChange envía email', async () => {
    const before = getHook(Supervisores, 'beforeChange');
    expect(await before({ data: { password: 'x', email: 'e' }, operation: 'update', req: {} as any })).toBeDefined();
    await before({ data: {}, operation: 'create', req: {} as any });

    const after = getHook(Supervisores, 'afterChange');
    await after({ doc: { email: 's@y.com', name: 'S' }, operation: 'create', req: {} as any });
    expect((payload as any).sendEmail).toHaveBeenCalled();
  });
});
