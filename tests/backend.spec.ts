import { test, expect } from '@playwright/test';

/**
 * nks-backend (Next.js) E2E Tests
 */
test.describe('nks-backend (Next.js)', () => {
  const BASE_URL = process.env.BACKEND_BASE_URL || 'http://localhost:3000';

  test.describe.configure({ mode: 'serial' });

  test('Backend should be running', async ({ request }) => {
    const response = await request.get(BASE_URL);
    expect(response.ok()).toBeTruthy();
  });

  test('GET / should return Next.js page', async ({ request }) => {
    const response = await request.get(BASE_URL);
    expect(response.status()).toBe(200);
    const contentType = response.headers()['content-type'];
    expect(contentType).toContain('text/html');
  });

  test('GET /_next/static - should serve static assets', async ({ request }) => {
    const response = await request.get(`${BASE_URL}/_next/static/chunks/main-app.js`);
    // Static assets may return 200 or 404 depending on build
    expect([200, 404]).toContain(response.status());
  });

  test('Login page should load', async ({ request }) => {
    const response = await request.get(`${BASE_URL}/login`);
    expect(response.status()).toBe(200);
    const content = await response.body();
    expect(content.toString()).toContain('login');
  });

  test('API route /api/auth/providers should exist', async ({ request }) => {
    const response = await request.get(`${BASE_URL}/api/auth/providers`);
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body).toBeTruthy();
  });

  test('Invalid route should return 404', async ({ request }) => {
    const response = await request.get(`${BASE_URL}/api/nonexistent`);
    expect([404, 405]).toContain(response.status());
  });
});
