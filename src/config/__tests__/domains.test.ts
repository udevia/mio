// jest resuelve domains.js antes que domains.ts; forzamos el .ts (el que usa el backend)
const domains = require('../domains.ts');

describe('config/domains', () => {
  it('deriva URLs de producción a partir de dominio y protocolo', () => {
    // Agnóstico al ambiente: se derivan del dominio+protocolo (quality y prod difieren).
    expect(domains.FRONTEND_URL).toBe(`${domains.PROTOCOL}://${domains.FRONTEND_DOMAIN}`);
    expect(domains.BACKEND_URL).toBe(`${domains.PROTOCOL}://${domains.BACKEND_DOMAIN}`);
    expect(domains.API_URL).toBe(`${domains.BACKEND_URL}/api`);
    expect(domains.ADMIN_URL).toBe(`${domains.BACKEND_URL}/admin`);
    expect(domains.MEDIA_URL).toBe(`${domains.BACKEND_URL}/media`);
  });

  it('expone URLs de desarrollo', () => {
    expect(domains.DEV_FRONTEND_URL).toBe('http://localhost:3000');
    expect(domains.DEV_BACKEND_URL).toBe('http://localhost:8000');
    expect(domains.DEV_API_URL).toBe('http://localhost:8000/api');
  });

  it('ALLOWED_ORIGINS incluye frontend, backend y localhost', () => {
    expect(domains.ALLOWED_ORIGINS).toContain(domains.FRONTEND_URL);
    expect(domains.ALLOWED_ORIGINS).toContain(domains.BACKEND_URL);
    expect(domains.ALLOWED_ORIGINS).toContain('http://localhost:8080');
    expect(domains.ALLOWED_ORIGINS.length).toBeGreaterThan(5);
  });

  it('NEXT_IMAGE_DOMAINS incluye los dominios base', () => {
    expect(domains.NEXT_IMAGE_DOMAINS).toContain(domains.FRONTEND_DOMAIN);
    expect(domains.NEXT_IMAGE_DOMAINS).toContain(domains.BACKEND_DOMAIN);
    expect(domains.NEXT_IMAGE_DOMAINS).toContain('localhost');
  });

  it('CURRENT_* usan valores de producción cuando NODE_ENV no es development', () => {
    // En el harness de jest NODE_ENV = 'test' (no 'development')
    expect(domains.CURRENT_FRONTEND_URL).toBe(domains.FRONTEND_URL);
    expect(domains.CURRENT_API_URL).toBe(domains.API_URL);
    expect(domains.CURRENT_MEDIA_URL).toBe(domains.MEDIA_URL);
    // CURRENT_BACKEND_URL prioriza PAYLOAD_URL si existe
    expect(domains.CURRENT_BACKEND_URL).toBe(
      process.env.PAYLOAD_URL || domains.BACKEND_URL
    );
  });

  it('ENV_CONFIG refleja las URLs actuales', () => {
    expect(domains.ENV_CONFIG.NEXT_PUBLIC_WEBSITE_URL).toBe(domains.CURRENT_FRONTEND_URL);
    expect(domains.ENV_CONFIG.NEXT_PUBLIC_REST_API_ENDPOINT).toBe(domains.CURRENT_API_URL);
    expect(domains.ENV_CONFIG.PAYLOAD_URL).toBe(domains.CURRENT_BACKEND_URL);
  });
});
