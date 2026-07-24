import { execSync } from 'child_process';
import path from 'path';

// Corre el seed idempotente antes de la suite (crea admin/productos e2e y
// limpia artefactos de corridas anteriores).
export default async function globalSetup() {
  const backendDir = path.resolve(__dirname, '..');
  execSync('npx cross-env PAYLOAD_CONFIG_PATH=src/payload.config.ts ts-node e2e/seed.ts', {
    cwd: backendDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      E2E_MONGO_URL: process.env.E2E_MONGO_URL || 'mongodb://127.0.0.1:27017/backend-loan',
      // El seed no debe tocar integraciones externas reales
      KOMMO_CLIENT_ID: '', KOMMO_CLIENT_SECRET: '', KOMMO_SUBDOMAIN: '', KOMMO_ACCESS_TOKEN: '', KOMMO_REFRESH_TOKEN: '',
      MJ_APIKEY_PUBLIC: '', MJ_APIKEY_PRIVATE: '',
      A2_SYNC_ENABLED: 'false',
    },
  });
}
