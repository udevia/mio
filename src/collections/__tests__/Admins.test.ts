import Admins from '../Admins';
import payload from 'payload';
import { getHook, findField } from '../../__tests__/helpers';

beforeEach(() => {
  (payload as any).sendEmail = jest.fn();
});

describe('Admins config', () => {
  it('slug y auth', () => {
    expect(Admins.slug).toBe('admins');
    expect((Admins.auth as any).useAPIKey).toBe(true);
  });

  it('genera subject/HTML de forgotPassword', () => {
    const fp = (Admins.auth as any).forgotPassword;
    const args = { req: {}, token: 't', user: { name: 'Ana' } };
    expect(fp.generateEmailSubject(args)).toContain('Ana');
    expect(typeof fp.generateEmailHTML(args)).toBe('string');
  });

  it('admin.hidden depende de menuConfig.showAdmin', () => {
    const hidden = Admins.admin!.hidden as any;
    expect(hidden({ user: { menuConfig: { showAdmin: false } } })).toBe(true);
    expect(hidden({ user: { menuConfig: { showAdmin: true } } })).toBe(false);
  });

  it('tiene campo name requerido', () => {
    expect(findField(Admins, 'name').required).toBe(true);
  });
});

describe('Admins access', () => {
  const user = { users: { read: true, update: false, create: true, delete: false } };
  const a = (fn: any, u: any) => fn({ req: { user: u } });

  it('mapea permisos del grupo users', () => {
    expect(a(Admins.access!.read!, user)).toBe(true);
    expect(a(Admins.access!.update!, user)).toBe(false);
    expect(a(Admins.access!.create!, user)).toBe(true);
    expect(a(Admins.access!.delete!, user)).toBe(false);
  });

  it('sin usuario => undefined (falsy)', () => {
    expect(a(Admins.access!.read!, undefined)).toBeFalsy();
  });
});

describe('Admins afterChange', () => {
  const hook = getHook(Admins, 'afterChange');

  it('envía email de bienvenida al crear', async () => {
    await hook({ doc: { email: 'x@y.com', name: 'Ana' }, operation: 'create', req: {} as any });
    expect((payload as any).sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'x@y.com' })
    );
  });

  it('no envía email en update', async () => {
    await hook({ doc: { email: 'x@y.com', name: 'Ana' }, operation: 'update', req: {} as any });
    expect((payload as any).sendEmail).not.toHaveBeenCalled();
  });
});
