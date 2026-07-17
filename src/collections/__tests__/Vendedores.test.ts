import Vendedores from '../Vendedores';
import payload from 'payload';
import { getHook, findField } from '../../__tests__/helpers';

beforeEach(() => {
  (payload as any).sendEmail = jest.fn();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('Vendedores config y validate dni', () => {
  it('slug', () => expect(Vendedores.slug).toBe('vendedores'));

  const validate = () => findField(Vendedores, 'dni').validate as any;
  it('rechaza vacío / letras', () => {
    expect(validate()('')).toContain('obligatoria');
    expect(validate()('12a')).toContain('solo números');
  });
  it('valida rango de longitud', () => {
    expect(validate()('123')).toContain('entre 6 y 12');
    expect(validate()('123456')).toBe(true);
  });

  it('forgotPassword genera subject/HTML', () => {
    const fp = (Vendedores.auth as any).forgotPassword;
    const args = { req: {}, token: 't', user: { name: 'V' } };
    expect(fp.generateEmailSubject(args)).toContain('V');
    expect(typeof fp.generateEmailHTML(args)).toBe('string');
  });

  it('hidden depende de showAdmin', () => {
    const hidden = Vendedores.admin!.hidden as any;
    expect(hidden({ user: {} })).toBe(true);
    expect(hidden({ user: { menuConfig: { showAdmin: true } } })).toBe(false);
  });
});

describe('Vendedores access', () => {
  const a = (fn: any, user: any) => fn({ req: { user } });

  it('read público (sin user) => true', () => {
    expect(a(Vendedores.access!.read!, undefined)).toBe(true);
  });
  it('admin lee si users.read no es false', () => {
    expect(a(Vendedores.access!.read!, { collection: 'admins', users: { read: false } })).toBe(false);
    expect(a(Vendedores.access!.read!, { collection: 'admins', users: {} })).toBe(true);
  });
  it('update: sin user false, vendedor su perfil true, admin según permiso', () => {
    expect(a(Vendedores.access!.update!, undefined)).toBe(false);
    expect(a(Vendedores.access!.update!, { collection: 'vendedores' })).toBe(true);
    expect(a(Vendedores.access!.update!, { collection: 'admins', users: { update: false } })).toBe(false);
  });
  it('create/delete solo admins', () => {
    expect(a(Vendedores.access!.create!, undefined)).toBe(false);
    expect(a(Vendedores.access!.create!, { collection: 'vendedores' })).toBe(false);
    expect(a(Vendedores.access!.create!, { collection: 'admins', users: {} })).toBe(true);
    expect(a(Vendedores.access!.delete!, { collection: 'admins', users: {} })).toBe(true);
  });
});

describe('Vendedores hooks', () => {
  it('beforeChange loguea y devuelve data', async () => {
    const before = getHook(Vendedores, 'beforeChange');
    const data = { email: 'v@y.com', password: 'x' };
    expect(await before({ data, operation: 'update', req: {} as any })).toBe(data);
    expect(await before({ data: { email: 'v@y.com' }, operation: 'create', req: {} as any })).toBeDefined();
  });

  it('afterChange envía email al crear', async () => {
    const after = getHook(Vendedores, 'afterChange');
    await after({ doc: { email: 'v@y.com', name: 'V' }, operation: 'create', req: {} as any });
    expect((payload as any).sendEmail).toHaveBeenCalled();
  });
});
