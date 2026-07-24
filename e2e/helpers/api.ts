import { APIRequestContext, Page, expect } from '@playwright/test';

export const E2E_ADMIN = {
  email: 'e2e-admin@test.local',
  password: 'E2ePass123!',
};

// Login REST del panel (colección admins, auth nativa de Payload).
export async function adminToken(request: APIRequestContext): Promise<string> {
  const res = await request.post('/api/admins/login', {
    data: { email: E2E_ADMIN.email, password: E2E_ADMIN.password },
  });
  expect(res.ok(), `login admin falló: ${res.status()} ${await res.text()}`).toBeTruthy();
  const body = await res.json();
  return body.token;
}

export const authHeaders = (token: string) => ({ Authorization: `JWT ${token}` });

export async function createDoc(request: APIRequestContext, token: string, collection: string, data: any) {
  const res = await request.post(`/api/${collection}`, { headers: authHeaders(token), data });
  const body = await res.json().catch(() => ({}));
  expect(res.ok(), `create ${collection} falló: ${res.status()} ${JSON.stringify(body)}`).toBeTruthy();
  return body.doc;
}

export async function updateDoc(request: APIRequestContext, token: string, collection: string, id: string, data: any) {
  const res = await request.patch(`/api/${collection}/${id}`, { headers: authHeaders(token), data });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok(), status: res.status(), body };
}

export async function deleteDoc(request: APIRequestContext, token: string, collection: string, id: string) {
  const res = await request.delete(`/api/${collection}/${id}`, { headers: authHeaders(token) });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok(), status: res.status(), body };
}

// Tasa de cambio activa (las órdenes requieren la relación `exchange`).
export async function activeExchangeId(request: APIRequestContext, token: string): Promise<string> {
  const res = await request.get('/api/exchange?where[is_active][equals]=true&limit=1', { headers: authHeaders(token) });
  const body = await res.json();
  expect(body.docs?.length, 'no hay tasa de cambio activa en la BD').toBeGreaterThan(0);
  return body.docs[0].id;
}

// Login por la pantalla real del panel de administración.
export async function adminLoginUI(page: Page) {
  await page.goto('/admin/login');
  await page.fill('#field-email', E2E_ADMIN.email);
  await page.fill('#field-password', E2E_ADMIN.password);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/admin(?!\/login)/, { timeout: 20000 });
}
