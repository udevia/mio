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

  const a = async (fn: any, user: any) => fn({ req: { user } });
  const SA = { collection: 'admins', role: { isSuperAdmin: true } };

  it('read/update: admin y propio supervisor sí, resto no', async () => {
    expect(await a(Supervisores.access!.read!, SA)).toBe(true);
    expect(await a(Supervisores.access!.read!, { collection: 'supervisores', id: 's1' })).toBe(true);
    expect(await a(Supervisores.access!.read!, { collection: 'users' })).toBe(false);
    expect(await a(Supervisores.access!.update!, { collection: 'supervisores', id: 's1' })).toBe(true);
    expect(await a(Supervisores.access!.update!, undefined)).toBe(false);
  });

  it('create/delete solo admins', async () => {
    expect(await a(Supervisores.access!.create!, SA)).toBe(true);
    expect(await a(Supervisores.access!.create!, { collection: 'supervisores', id: 's1' })).toBe(false);
    expect(await a(Supervisores.access!.delete!, SA)).toBe(true);
    expect(await a(Supervisores.access!.delete!, undefined)).toBe(false);
  });

  it('forgotPassword genera subject/HTML', () => {
    const fp = (Supervisores.auth as any).forgotPassword;
    const args = { req: {}, token: 't', user: { name: 'S' } };
    expect(fp.generateEmailSubject(args)).toContain('S');
    expect(typeof fp.generateEmailHTML(args)).toBe('string');
  });

  it('hidden depende de showAdmin', () => {
    const hidden = Supervisores.admin!.hidden as any;
    expect(hidden({ user: { collection: 'supervisores' } })).toBe(true);
    expect(hidden({ user: { collection: 'admins', role: { menuVisibility: { showAdmin: true } } } })).toBe(false);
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
