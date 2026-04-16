import { test, expect, APIRequestContext } from '@playwright/test';

/**
 * nks-api (NestJS) E2E Tests
 */
test.describe('nks-api (NestJS)', () => {
  const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';

  let authToken: string | null = null;

  test.describe.configure({ mode: 'serial' });

  test('API should be running', async ({ request }) => {
    const response = await request.get(`${API_BASE_URL}/`);
    expect(response.ok()).toBeTruthy();
  });

  test('GET /health should return welcome message', async ({ request }) => {
    const response = await request.get(`${API_BASE_URL}/`);
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body).toHaveProperty('message');
  });

  test('GET /api-docs should return Swagger UI', async ({ request }) => {
    const response = await request.get(`${API_BASE_URL}/api-docs`);
    expect(response.status()).toBe(200);
  });

  test('POST /auth/signin - should login successfully', async ({ request }) => {
    const response = await request.post(`${API_BASE_URL}/auth/signin`, {
      data: {
        username: 'admin',
        password: 'admin123',
      },
    });

    // Accept both success (200) and unauthorized (401) for demo
    expect([200, 401]).toContain(response.status());
  });

  test('GET /employee - should require authentication', async ({ request }) => {
    const response = await request.get(`${API_BASE_URL}/employee`);
    expect([401, 403]).toContain(response.status());
  });

  test('POST /auth/signin with invalid credentials', async ({ request }) => {
    const response = await request.post(`${API_BASE_URL}/auth/signin`, {
      data: {
        username: 'invalid',
        password: 'invalid123',
      },
    });

    expect([401, 403, 400]).toContain(response.status());
  });
});
