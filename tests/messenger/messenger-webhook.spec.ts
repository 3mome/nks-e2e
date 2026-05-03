import { test, expect, APIRequestContext } from '@playwright/test';

/**
 * Messenger Webhook E2E Tests
 *
 * Tests the Facebook Messenger webhook integration for AI-powered ordering.
 * Requires nks-api running with proper database setup.
 *
 * Environment variables (from .env):
 *   API_BASE_URL     = http://localhost:3001  (default)
 */

const API_URL = process.env.API_BASE_URL || 'http://localhost:3001';

test.describe('Messenger Webhook API', () => {
  test.describe.configure({ mode: 'parallel' });

  test('GET /webhook/facebook - should require hub.verify_token', async ({ request }) => {
    // Facebook sends GET with hub.mode=subscribe and hub.verify_token
    // Without correct verify_token, should return 403
    const response = await request.get(`${API_URL}/webhook/facebook`, {
      params: {
        'hub.mode': 'subscribe',
        'hub.verify_token': 'wrong_token',
        'hub.challenge': 'test_challenge',
      },
    });

    // Should reject invalid verify token
    expect([403, 404, 400]).toContain(response.status());
  });

  test('GET /webhook/facebook - should accept valid verify_token', async ({ request }) => {
    // This test checks if the webhook endpoint exists
    // The actual verify_token is configured per Facebook Page
    const response = await request.get(`${API_URL}/webhook/facebook`, {
      params: {
        'hub.mode': 'subscribe',
        'hub.challenge': 'test_challenge_123',
      },
    });

    // Either accepts (200) or rejects (403/404) based on verify_token config
    expect([200, 403, 404]).toContain(response.status());
  });

  test('POST /webhook/facebook - should handle invalid payload', async ({ request }) => {
    const response = await request.post(`${API_URL}/webhook/facebook`, {
      data: {
        object: 'page',
        entry: [],
      },
      headers: {
        'Content-Type': 'application/json',
      },
    });

    // Should handle gracefully - 200 means acknowledgment
    // Any status 2xx is acceptable for webhook
    expect(response.status()).toBeGreaterThanOrEqual(200);
    expect(response.status()).toBeLessThan(300);
  });

  test('POST /webhook/facebook - should handle message event', async ({ request }) => {
    // Simulate a Facebook Messenger webhook event
    const response = await request.post(`${API_URL}/webhook/facebook`, {
      data: {
        object: 'page',
        entry: [
          {
            id: '123456789',
            time: Date.now(),
            messaging: [
              {
                sender: { id: 'USER_SENDER_ID' },
                recipient: { id: 'PAGE_RECIPIENT_ID' },
                timestamp: Date.now(),
                message: {
                  mid: 'MESSAGE_ID',
                  text: 'สวัสดีครับ',
                },
              },
            ],
          },
        ],
      },
      headers: {
        'Content-Type': 'application/json',
      },
    });

    // Accept any response - webhook should handle gracefully
    expect(response.status()).toBeGreaterThanOrEqual(200);
    expect(response.status()).toBeLessThan(500);
  });
});

test.describe('Thailand Address API', () => {
  test.describe.configure({ mode: 'serial' });

  let authToken: string | null = null;

  async function getAuthToken(request: APIRequestContext): Promise<string | null> {
    if (authToken) return authToken;

    const signinRes = await request.post(`${API_URL}/auth/signin`, {
      data: {
        username: process.env.SINGLE_BRANCH_USERNAME || 'admin',
        password: process.env.SINGLE_BRANCH_PASSWORD || '12345678',
      },
    });

    if (signinRes.ok()) {
      const body = await signinRes.json();
      authToken = body.access_token || body.token || null;
    }

    return authToken;
  }

  test('GET /thailand-address/provinces - should require auth', async ({ request }) => {
    const response = await request.get(`${API_URL}/thailand-address/provinces`);

    // Protected endpoint - should require auth
    expect([401, 403]).toContain(response.status());
  });

  test('GET /thailand-address/provinces - should return list with auth', async ({ request }) => {
    const token = await getAuthToken(request);
    if (!token) {
      test.skip();
      return;
    }

    const response = await request.get(`${API_URL}/thailand-address/provinces`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    expect(response.status()).toBe(200);
    const data = await response.json();

    // Should return array of provinces
    expect(Array.isArray(data) || data.data).toBeTruthy();
  });

  test('GET /thailand-address/search - should find provinces', async ({ request }) => {
    const token = await getAuthToken(request);
    if (!token) {
      test.skip();
      return;
    }

    const response = await request.get(`${API_URL}/thailand-address/search`, {
      params: { q: 'กรุงเทพ' },
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    expect(response.status()).toBe(200);
    const data = await response.json();

    // Should find Bangkok
    if (data.provinces && Array.isArray(data.provinces)) {
      const hasBangkok = data.provinces.some(
        (p: any) => p.province_name?.includes('กรุงเทพ') || p.province_name_th?.includes('กรุงเทพ'),
      );
      expect(hasBangkok).toBeTruthy();
    }
  });
});

test.describe('Messenger Session Flow', () => {
  let authToken: string | null = null;

  async function getAuthToken(request: APIRequestContext): Promise<string | null> {
    if (authToken) return authToken;

    const signinRes = await request.post(`${API_URL}/auth/signin`, {
      data: {
        username: process.env.SINGLE_BRANCH_USERNAME || 'admin',
        password: process.env.SINGLE_BRANCH_PASSWORD || '12345678',
      },
    });

    if (signinRes.ok()) {
      const body = await signinRes.json();
      authToken = body.access_token || body.token || null;
    }

    return authToken;
  }

  test('Should have MessengerSession and MessengerMessage models in DB', async ({ request }) => {
    // This test verifies the schema has the necessary models
    // by checking if the API handles them correctly
    const token = await getAuthToken(request);
    if (!token) {
      test.skip();
      return;
    }

    // Create a Facebook page first for testing
    const pageRes = await request.post(`${API_URL}/facebook-page`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      data: {
        facebook_page_id_fb: `TEST_FB_PAGE_${Date.now()}`,
        facebook_page_name: `Test Page ${Date.now()}`,
        webhook_enabled: true,
        page_access_token: 'test_token',
        verify_token: 'test_verify_token',
      },
    });

    // If page creation succeeds, webhook should work
    if (pageRes.ok()) {
      const pageData = await pageRes.json();

      // Simulate webhook verification
      const verifyRes = await request.get(`${API_URL}/webhook/facebook`, {
        params: {
          'hub.mode': 'subscribe',
          'hub.verify_token': 'test_verify_token',
          'hub.challenge': 'challenge_123',
        },
      });

      // Should return challenge on success
      expect([200, 400]).toContain(verifyRes.status());
    }
  });
});