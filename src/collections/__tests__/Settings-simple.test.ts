import Settings from '../Settings-simple';

describe('Settings-simple', () => {
  it('slug y defaults', () => {
    expect(Settings.slug).toBe('settings');
    const fieldNames = (Settings.fields as any[]).map((f) => f.name);
    expect(fieldNames).toEqual(['name', 'storeName', 'defaultTax', 'isActive']);
  });

  const a = (fn: any, user: any) => fn({ req: { user } });

  it('todo el acceso requiere admin', () => {
    for (const fn of [
      Settings.access!.read!,
      Settings.access!.update!,
      Settings.access!.create!,
      Settings.access!.delete!,
    ]) {
      expect(a(fn, undefined)).toBe(false);
      expect(a(fn, { collection: 'users' })).toBe(false);
      expect(a(fn, { collection: 'admins' })).toBe(true);
    }
  });
});
