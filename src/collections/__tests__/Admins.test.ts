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

  it('admin.hidden depende de menuVisibility.showAdmin', () => {
    const hidden = Admins.admin!.hidden as any;
    expect(hidden({ user: { collection: 'admins', role: { menuVisibility: { showAdmin: false } } } })).toBe(true);
    expect(hidden({ user: { collection: 'admins', role: { menuVisibility: { showAdmin: true } } } })).toBe(false);
  });

  it('tiene campo name requerido', () => {
    expect(findField(Admins, 'name').required).toBe(true);
  });
});

describe('Admins access', () => {
  const a = async (fn: any, u: any) => fn({ req: { user: u } });

  it('super-admin puede todo', async () => {
    const sa = { collection: 'admins', role: { isSuperAdmin: true } };
    expect(await a(Admins.access!.read!, sa)).toBe(true);
    expect(await a(Admins.access!.update!, sa)).toBe(true);
    expect(await a(Admins.access!.create!, sa)).toBe(true);
    expect(await a(Admins.access!.delete!, sa)).toBe(true);
  });

  it('respeta permisos puntuales del recurso admin', async () => {
    const u = { collection: 'admins', role: { permissions: { system: { read: true, create: true } } } };
    expect(await a(Admins.access!.read!, u)).toBe(true);
    expect(await a(Admins.access!.update!, u)).toBe(false);
    expect(await a(Admins.access!.create!, u)).toBe(true);
    expect(await a(Admins.access!.delete!, u)).toBe(false);
  });

  it('sin usuario => false', async () => {
    expect(await a(Admins.access!.read!, undefined)).toBeFalsy();
  });

  it('access.admin: gate de entrada al panel según canAccessAdminPanel', async () => {
    const adminGate = (Admins.access as any).admin;
    expect(await a(adminGate, { collection: 'admins', role: { isSuperAdmin: true } })).toBe(true);
    expect(await a(adminGate, { collection: 'admins', role: { canAccessAdminPanel: true } })).toBe(true);
    expect(await a(adminGate, { collection: 'admins', role: { canAccessAdminPanel: false } })).toBe(false);
    expect(await a(adminGate, undefined)).toBe(false);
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

describe('Admins beforeChange — mustChangePassword (auto-limpieza)', () => {
  const hook = (Admins.hooks as any).beforeChange[0];
  it('limpia el flag cuando el usuario cambia SU propia contraseña', () => {
    const out = hook({ data: { password: 'nueva', mustChangePassword: true }, operation: 'update', req: { user: { id: '1' } }, originalDoc: { id: '1' } });
    expect(out.mustChangePassword).toBe(false);
  });
  it('NO limpia si el cambio lo hace otro admin (reset)', () => {
    const out = hook({ data: { password: 'nueva', mustChangePassword: true }, operation: 'update', req: { user: { id: '2' } }, originalDoc: { id: '1' } });
    expect(out.mustChangePassword).toBe(true);
  });
  it('no toca el flag si no hay cambio de contraseña, ni en create', () => {
    const out = hook({ data: { name: 'x' }, operation: 'update', req: { user: { id: '1' } }, originalDoc: { id: '1' } });
    expect(out.mustChangePassword).toBeUndefined();
    const out2 = hook({ data: { password: 'p' }, operation: 'create', req: { user: { id: '1' } }, originalDoc: null });
    expect(out2.mustChangePassword).toBeUndefined();
  });
});
