import Media from '../Media';

describe('Media', () => {
  it('read público y upload con tamaños card/feature', async () => {
    expect(await Media.access.read({ req: {} })).toBe(true);
    const sizes = (Media.upload as any).imageSizes.map((s: any) => s.name);
    expect(sizes).toEqual(['card', 'feature']);
    expect((Media.upload as any).adminThumbnail).toBe('card');
  });

  it('alt es requerido', () => {
    expect(Media.fields[0]).toMatchObject({ name: 'alt', required: true });
  });

  it('admin.hidden oculta si no hay permiso de utils', () => {
    expect(Media.admin.hidden({ user: { collection: 'admins', role: { menuVisibility: { showUtils: false } } } })).toBe(true);
  });
});
