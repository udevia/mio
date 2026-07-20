import FinancialDocuments from '../FinancialDocuments';

describe('FinancialDocuments access', () => {
  const a = FinancialDocuments.access as any;
  const SA = { collection: 'admins', role: { isSuperAdmin: true } };

  it('read solo admins o supervisores', async () => {
    expect(await a.read({ req: { user: SA } })).toBe(true);
    expect(await a.read({ req: { user: { collection: 'supervisores' } } })).toBe(true);
    expect(await a.read({ req: { user: { collection: 'users' } } })).toBe(false);
    expect(await a.read({ req: { user: null } })).toBe(false);
  });

  it('create abierto para todos (checkout invitado)', async () => {
    expect(await a.create()).toBe(true);
  });

  it('update solo admins o supervisores', async () => {
    expect(await a.update({ req: { user: { collection: 'supervisores' } } })).toBe(true);
    expect(await a.update({ req: { user: { collection: 'users' } } })).toBe(false);
    expect(await a.update({ req: { user: null } })).toBe(false);
  });

  it('delete solo admins', async () => {
    expect(await a.delete({ req: { user: SA } })).toBe(true);
    expect(await a.delete({ req: { user: { collection: 'supervisores' } } })).toBe(false);
    expect(await a.delete({ req: { user: null } })).toBe(false);
  });

  it('es colección de upload', () => {
    expect(FinancialDocuments.upload).toBeTruthy();
  });
});
