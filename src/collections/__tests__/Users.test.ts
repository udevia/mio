import Users from '../Users';
import payload from 'payload';
import { getHook, findField } from '../../__tests__/helpers';

beforeEach(() => {
  (payload as any).sendEmail = jest.fn();
  (payload as any).find = jest.fn().mockResolvedValue({ docs: [] });
  (payload as any).update = jest.fn().mockResolvedValue({});
  (payload as any).create = jest.fn().mockResolvedValue({ id: 'new' });
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('Users config y validate de dni', () => {
  it('slug y auth', () => {
    expect(Users.slug).toBe('users');
    expect((Users.auth as any).tokenExpiration).toBe(34560000);
  });

  const validate = () => findField(Users, 'dni').validate as any;

  it('rechaza dni vacío', () => {
    expect(validate()(undefined)).toBe('La cédula/RIF es obligatoria');
  });
  it('rechaza dni con letras', () => {
    expect(validate()('12A45')).toContain('solo números');
  });
  it('rechaza dni muy corto o muy largo', () => {
    expect(validate()('123')).toContain('entre 6 y 12');
    expect(validate()('1234567890123')).toContain('entre 6 y 12');
  });
  it('acepta dni válido', () => {
    expect(validate()('12345678')).toBe(true);
  });

  it('forgotPassword genera subject/HTML', () => {
    const fp = (Users.auth as any).forgotPassword;
    const args = { req: {}, token: 't', user: { name: 'Ana' } };
    expect(fp.generateEmailSubject(args)).toContain('Ana');
    expect(typeof fp.generateEmailHTML(args)).toBe('string');
  });

  it('admin.hidden depende de showSales', () => {
    const hidden = Users.admin!.hidden as any;
    expect(hidden({ user: { collection: 'admins', role: { menuVisibility: { showSales: true } } } })).toBe(false);
    expect(hidden({ user: { collection: 'vendedores' } })).toBe(true);
  });
});

describe('Users access', () => {
  const a = async (fn: any, user: any) => fn({ req: { user } });

  it('vendedor puede leer y actualizar', async () => {
    expect(await a(Users.access!.read!, { collection: 'vendedores' })).toBe(true);
    expect(await a(Users.access!.update!, { collection: 'vendedores' })).toBe(true);
  });
  it('admin depende de permisos customers', async () => {
    expect(await a(Users.access!.read!, { collection: 'admins', role: { permissions: { customers: { read: true } } } })).toBe(true);
    expect(await a(Users.access!.delete!, { collection: 'admins', role: { permissions: {} } })).toBe(false);
  });
  it('create siempre permitido', async () => {
    expect(await a(Users.access!.create!, undefined)).toBe(true);
  });
  it('sin permisos => false', async () => {
    expect(await a(Users.access!.read!, {})).toBe(false);
  });
});

describe('Users beforeChange (createdBy)', () => {
  const hook = getHook(Users, 'beforeChange');

  it('vendedor => createdBy relationTo vendedores', async () => {
    const data = await hook({
      data: {}, operation: 'create',
      req: { user: { collection: 'vendedores', id: 'v1' } } as any,
    });
    expect(data.createdBy).toEqual({ relationTo: 'vendedores', value: 'v1' });
  });

  it('user => createdBy relationTo users', async () => {
    const data = await hook({
      data: {}, operation: 'create',
      req: { user: { collection: 'users', id: 'u1' } } as any,
    });
    expect(data.createdBy).toEqual({ relationTo: 'users', value: 'u1' });
  });

  it('update no fija createdBy', async () => {
    const data = await hook({ data: {}, operation: 'update', req: { user: { collection: 'vendedores', id: 'v1' } } as any });
    expect(data.createdBy).toBeUndefined();
  });
});

describe('Users afterChange (create)', () => {
  const hook = getHook(Users, 'afterChange');
  const baseDoc = { id: 'u1', email: 'x@y.com', name: 'Ana', dni: '12345678', phone: '123' };

  it('sin verificación => email de bienvenida, sin update', async () => {
    (payload as any).find.mockResolvedValue({ docs: [{ registration: { requireEmailVerification: false } }] });
    await hook({ doc: baseDoc, operation: 'create', req: { body: {} } as any });
    expect((payload as any).sendEmail).toHaveBeenCalledWith(expect.objectContaining({ subject: expect.stringContaining('Bienvenido') }));
    expect((payload as any).update).not.toHaveBeenCalled();
  });

  it('con verificación => update de token y email de verificación', async () => {
    (payload as any).find.mockResolvedValue({ docs: [{ registration: { requireEmailVerification: true } }] });
    await hook({ doc: baseDoc, operation: 'create', req: { body: {} } as any });
    expect((payload as any).update).toHaveBeenCalledWith(expect.objectContaining({
      collection: 'users',
      data: expect.objectContaining({ emailVerified: false }),
    }));
    expect((payload as any).sendEmail).toHaveBeenCalledWith(expect.objectContaining({ subject: expect.stringContaining('Verifica') }));
  });

  it('crea address e invoice si vienen en el body', async () => {
    (payload as any).find.mockResolvedValue({ docs: [{ registration: {} }] });
    await hook({ doc: baseDoc, operation: 'create', req: { body: { address: 'Calle 1', dniType: 'V' } } as any });
    const collections = (payload as any).create.mock.calls.map((c: any[]) => c[0].collection);
    expect(collections).toContain('addresses');
    expect(collections).toContain('invoices');
  });

  it('update no dispara nada', async () => {
    await hook({ doc: baseDoc, operation: 'update', req: { body: {} } as any });
    expect((payload as any).sendEmail).not.toHaveBeenCalled();
  });
});
