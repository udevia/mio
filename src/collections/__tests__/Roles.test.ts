import Roles from '../Roles';
import { findField } from '../../__tests__/helpers';

describe('Roles', () => {
  it('slug y useAsTitle', () => {
    expect(Roles.slug).toBe('roles');
    expect((Roles.admin as any).useAsTitle).toBe('name');
  });

  it('name requerido y único', () => {
    const name = findField(Roles, 'name');
    expect(name.required).toBe(true);
    expect(name.unique).toBe(true);
  });

  it('tiene grupo permissions y menuVisibility', () => {
    expect(findField(Roles, 'permissions')).toBeDefined();
    expect(findField(Roles, 'menuVisibility')).toBeDefined();
    expect(findField(Roles, 'isSuperAdmin').type).toBe('checkbox');
  });

  describe('access', () => {
    const a = Roles.access as any;
    const superAdmin = { collection: 'admins', role: { isSuperAdmin: true } };
    const noSuper = { collection: 'admins', role: { permissions: { system: { read: true } } } };

    it('create/update/delete sólo super-admin', async () => {
      expect(await a.create({ req: { user: superAdmin } })).toBe(true);
      expect(await a.create({ req: { user: noSuper } })).toBe(false);
      expect(await a.update({ req: { user: superAdmin } })).toBe(true);
      expect(await a.delete({ req: { user: noSuper } })).toBe(false);
    });

    it('read con permiso admin.read', async () => {
      expect(await a.read({ req: { user: noSuper } })).toBe(true);
      expect(await a.read({ req: { user: { collection: 'admins', role: { permissions: {} } } } })).toBe(false);
    });
  });

  describe('hooks invalidan cache sin lanzar', () => {
    it('afterChange con y sin id', () => {
      const afterChange = (Roles.hooks as any).afterChange[0];
      expect(() => afterChange({ doc: { id: 'r1' } })).not.toThrow();
      expect(() => afterChange({ doc: {} })).not.toThrow();
    });
    it('afterDelete con y sin id', () => {
      const afterDelete = (Roles.hooks as any).afterDelete[0];
      expect(() => afterDelete({ id: 'r2' })).not.toThrow();
      expect(() => afterDelete({})).not.toThrow();
    });
  });
});
