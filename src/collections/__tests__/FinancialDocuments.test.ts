import FinancialDocuments from '../FinancialDocuments';

describe('FinancialDocuments access', () => {
  const a = FinancialDocuments.access as any;

  it('read solo admins o supervisores', () => {
    expect(a.read({ req: { user: { collection: 'admins' } } })).toBe(true);
    expect(a.read({ req: { user: { collection: 'supervisores' } } })).toBe(true);
    expect(a.read({ req: { user: { collection: 'users' } } })).toBe(false);
    expect(a.read({ req: { user: null } })).toBe(false);
  });

  it('create abierto para todos (checkout invitado)', () => {
    expect(a.create()).toBe(true);
  });

  it('update solo admins o supervisores', () => {
    expect(a.update({ req: { user: { collection: 'supervisores' } } })).toBe(true);
    expect(a.update({ req: { user: { collection: 'users' } } })).toBe(false);
    expect(a.update({ req: { user: null } })).toBe(false);
  });

  it('delete solo admins', () => {
    expect(a.delete({ req: { user: { collection: 'admins' } } })).toBe(true);
    expect(a.delete({ req: { user: { collection: 'supervisores' } } })).toBe(false);
    expect(a.delete({ req: { user: null } })).toBe(false);
  });

  it('es colección de upload', () => {
    expect(FinancialDocuments.upload).toBeTruthy();
  });
});
