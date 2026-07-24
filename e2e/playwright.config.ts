import { defineConfig } from '@playwright/test';

/**
 * Suite e2e de integridad de inventario.
 *
 * Requisitos:
 *  - MongoDB local en 127.0.0.1:27017 con la BD `backend-loan` (dump de prod).
 *  - `yarn e2e:seed` corre automáticamente como globalSetup.
 *  - El backend lo levanta Playwright (webServer) apuntando a la BD LOCAL,
 *    ignorando el MONGODB_URI del .env (dotenv no pisa variables ya exportadas).
 *
 * Correr: yarn e2e   (o: npx playwright test --config e2e/playwright.config.ts)
 */
export default defineConfig({
  testDir: __dirname,
  globalSetup: require.resolve('./global-setup'),
  timeout: 90_000,
  expect: { timeout: 15_000 },
  // Flujos con estado real en la BD: serial para que los snapshots no se pisen.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BACKEND_URL || 'http://localhost:8000',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'yarn dev',
    url: 'http://localhost:8000/api/access',
    reuseExistingServer: true,
    timeout: 120_000,
    env: {
      MONGODB_URI: process.env.E2E_MONGO_URL || 'mongodb://127.0.0.1:27017/backend-loan',
      PORT: '8000',
      PAYLOAD_URL: 'http://localhost:8000',
      NODE_ENV: 'development',
      A2_SYNC_ENABLED: 'false',
      // Neutralizar integraciones externas: las órdenes e2e NO deben sincronizar
      // leads al Kommo real ni enviar correos (dotenv no pisa estas variables).
      KOMMO_CLIENT_ID: '',
      KOMMO_CLIENT_SECRET: '',
      KOMMO_SUBDOMAIN: '',
      KOMMO_ACCESS_TOKEN: '',
      KOMMO_REFRESH_TOKEN: '',
      MJ_APIKEY_PUBLIC: '',
      MJ_APIKEY_PRIVATE: '',
    },
  },
});
