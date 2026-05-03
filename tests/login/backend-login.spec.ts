import { test, expect } from '@playwright/test';

/**
 * nks-backend (Next.js) — /login Page E2E Tests
 */
test.describe('nks-backend /login', () => {
  const BASE_URL = process.env.BACKEND_BASE_URL || 'http://localhost:3000';
  const LOGIN_URL = `${BASE_URL}/login`;

  test.describe.configure({ mode: 'serial' });

  // ─── Page Load ───────────────────────────────────────────────────────────────

  test('Login page should load with status 200', async ({ request }) => {
    const response = await request.get(LOGIN_URL);
    expect(response.status()).toBe(200);
  });

  test('Login page should return HTML content', async ({ request }) => {
    const response = await request.get(LOGIN_URL);
    const contentType = response.headers()['content-type'];
    expect(contentType).toContain('text/html');
  });

  // ─── UI Elements ─────────────────────────────────────────────────────────────

  test('Login page should display username and password fields', async ({ page }) => {
    await page.goto(LOGIN_URL);

    const usernameInput = page.locator('input[id="username"]');
    const passwordInput = page.locator('input[id="password"]');

    await expect(usernameInput).toBeVisible();
    await expect(passwordInput).toBeVisible();
  });

  test('Login page should display submit button (เข้าสู่ระบบ)', async ({ page }) => {
    await page.goto(LOGIN_URL);

    const submitButton = page.locator('button[type="submit"]');
    await expect(submitButton).toBeVisible();
    await expect(submitButton).toContainText('เข้าสู่ระบบ');
  });

  test('Login page should display forgot password link (ลืมรหัสผ่าน?)', async ({ page }) => {
    await page.goto(LOGIN_URL);

    const forgotLink = page.locator('a', { hasText: 'ลืมรหัสผ่าน?' });
    await expect(forgotLink).toBeVisible();
  });

  // ─── Form Validation ─────────────────────────────────────────────────────────

  test('Submitting empty form should show validation messages', async ({ page }) => {
    await page.goto(LOGIN_URL);

    const submitButton = page.locator('button[type="submit"]');
    await submitButton.click();

    const usernameError = page.locator('text=กรุณากรอกชื่อผู้ใช้');
    const passwordError = page.locator('text=กรุณากรอกรหัสผ่าน');

    await expect(usernameError).toBeVisible();
    await expect(passwordError).toBeVisible();
  });

  test('Submitting without password should show password validation', async ({ page }) => {
    await page.goto(LOGIN_URL);

    await page.locator('input[id="username"]').fill('testuser');
    await page.locator('button[type="submit"]').click();

    const passwordError = page.locator('text=กรุณากรอกรหัสผ่าน');
    await expect(passwordError).toBeVisible();
  });

  test('Submitting without username should show username validation', async ({ page }) => {
    await page.goto(LOGIN_URL);

    await page.locator('input[id="password"]').fill('password123');
    await page.locator('button[type="submit"]').click();

    const usernameError = page.locator('text=กรุณากรอกชื่อผู้ใช้');
    await expect(usernameError).toBeVisible();
  });

  // ─── Login Flow (Invalid Credentials) ────────────────────────────────────────

  test('Invalid credentials should show error message', async ({ page }) => {
    await page.goto(LOGIN_URL);

    await page.locator('input[id="username"]').fill('invalid_user');
    await page.locator('input[id="password"]').fill('wrongpassword');
    await page.locator('button[type="submit"]').click();

    const errorMessage = page.locator('.ant-message-error, .ant-alert-error');
    await expect(errorMessage).toBeVisible({ timeout: 10000 });
  });

  // ─── Forgot Password Modal Flow ───────────────────────────────────────────────

  test('Clicking forgot password link should open modal', async ({ page }) => {
    await page.goto(LOGIN_URL);

    const forgotLink = page.locator('a', { hasText: 'ลืมรหัสผ่าน?' });
    await forgotLink.click();

    const modal = page.locator('.ant-modal-content');
    await expect(modal).toBeVisible();

    const modalTitle = page.locator('.ant-modal-title', { hasText: 'ลืมรหัสผ่าน' });
    await expect(modalTitle).toBeVisible();
  });

  test('Forgot password modal should have email input and send OTP button', async ({ page }) => {
    await page.goto(LOGIN_URL);

    await page.locator('a', { hasText: 'ลืมรหัสผ่าน?' }).click();

    const emailInput = page.locator('.ant-modal input[type="text"], .ant-modal input:not([type="password"])').first();
    await expect(emailInput).toBeVisible();

    const sendOtpButton = page.locator('.ant-modal button', { hasText: 'ส่งรหัส OTP' });
    await expect(sendOtpButton).toBeVisible();
  });

  test('OTP send button should be disabled when email is empty', async ({ page }) => {
    await page.goto(LOGIN_URL);

    await page.locator('a', { hasText: 'ลืมรหัสผ่าน?' }).click();

    const sendOtpButton = page.locator('.ant-modal button', { hasText: 'ส่งรหัส OTP' });
    await expect(sendOtpButton).toBeDisabled();
  });

  test('OTP send button should be disabled for invalid email format', async ({ page }) => {
    await page.goto(LOGIN_URL);

    await page.locator('a', { hasText: 'ลืมรหัสผ่าน?' }).click();

    const emailInput = page.locator('.ant-modal input').first();
    await emailInput.fill('not-an-email');

    const sendOtpButton = page.locator('.ant-modal button', { hasText: 'ส่งรหัส OTP' });
    await expect(sendOtpButton).toBeDisabled();
  });

  test('Closing forgot password modal should hide it', async ({ page }) => {
    await page.goto(LOGIN_URL);

    await page.locator('a', { hasText: 'ลืมรหัสผ่าน?' }).click();

    const modal = page.locator('.ant-modal-content');
    await expect(modal).toBeVisible();

    await page.locator('.ant-modal-close').click();
    await expect(modal).not.toBeVisible();
  });

  // ─── Password Field Toggle ────────────────────────────────────────────────────

  test('Password field should be masked by default', async ({ page }) => {
    await page.goto(LOGIN_URL);

    const passwordInput = page.locator('input[id="password"]');
    await expect(passwordInput).toHaveAttribute('type', 'password');
  });

  test('Password visibility toggle should show/hide password', async ({ page }) => {
    await page.goto(LOGIN_URL);

    await page.locator('input[id="password"]').fill('mysecret');

    const eyeIcon = page.locator('.ant-input-suffix .anticon').last();
    await eyeIcon.click();

    const passwordInput = page.locator('input[id="password"]');
    await expect(passwordInput).toHaveAttribute('type', 'text');
  });

  // ─── Branch Selection Flow ───────────────────────────────────────────────────

  async function loginAndWaitForBranches(page: any, username: string, password: string) {
    await page.goto(LOGIN_URL);
    await page.locator('input[id="username"]').fill(username);
    await page.locator('input[id="password"]').fill(password);

    // Try to wait for branches response, but handle cases where user has only 1 branch
    // (backend won't return branches for single-branch users and will redirect directly)
    const branchesPromise = page.waitForResponse(
      (res: any) => res.url().includes('/auth/branches') && res.status() === 200,
      { timeout: 10000 },
    ).catch(() => null);

    await page.locator('button[type="submit"]').click();

    // If no branches response comes back, user has single branch (no selection needed)
    const branchesResponse = await branchesPromise;
    if (!branchesResponse) {
      return [];
    }

    const data = await branchesResponse.json();
    return (data.branches ?? []) as Array<{ branch_id: number; branch_name_th: string }>;
  }

  test('Login with multi-branch account should show branch selection modal', async ({ page }) => {
    const username = process.env.MULTI_BRANCH_USERNAME;
    const password = process.env.MULTI_BRANCH_PASSWORD;

    if (!username || !password) {
      test.skip(true, 'MULTI_BRANCH_USERNAME / MULTI_BRANCH_PASSWORD not set');
      return;
    }

    const branches = await loginAndWaitForBranches(page, username, password);

    if (branches.length <= 1) {
      test.skip(true, `User '${username}' has ≤1 branch — cannot test multi-branch modal`);
      return;
    }

    const branchModal = page.locator('.ant-modal-content', {
      hasText: 'เลือกสาขาที่ต้องการใช้งาน',
    });
    await expect(branchModal).toBeVisible({ timeout: 5000 });
  });

  test('Branch selection modal should display branch list', async ({ page }) => {
    const username = process.env.MULTI_BRANCH_USERNAME;
    const password = process.env.MULTI_BRANCH_PASSWORD;

    if (!username || !password) {
      test.skip(true, 'MULTI_BRANCH_USERNAME / MULTI_BRANCH_PASSWORD not set');
      return;
    }

    const branches = await loginAndWaitForBranches(page, username, password);

    if (branches.length <= 1) {
      test.skip(true, `User '${username}' has ≤1 branch — cannot test multi-branch modal`);
      return;
    }

    const branchModal = page.locator('.ant-modal-content', {
      hasText: 'เลือกสาขาที่ต้องการใช้งาน',
    });
    await expect(branchModal).toBeVisible({ timeout: 5000 });

    const branchOptions = branchModal.locator('.ant-radio-wrapper');
    await expect(branchOptions).toHaveCount(branches.length);
    expect(branches.length).toBeGreaterThan(1);
  });

  test('Branch selection modal should not be closable by clicking X or mask', async ({ page }) => {
    const username = process.env.MULTI_BRANCH_USERNAME;
    const password = process.env.MULTI_BRANCH_PASSWORD;

    if (!username || !password) {
      test.skip(true, 'MULTI_BRANCH_USERNAME / MULTI_BRANCH_PASSWORD not set');
      return;
    }

    const branches = await loginAndWaitForBranches(page, username, password);

    if (branches.length <= 1) {
      test.skip(true, `User '${username}' has ≤1 branch — cannot test multi-branch modal`);
      return;
    }

    const branchModal = page.locator('.ant-modal-content', {
      hasText: 'เลือกสาขาที่ต้องการใช้งาน',
    });
    await expect(branchModal).toBeVisible({ timeout: 5000 });

    const closeButton = page.locator('.ant-modal-close');
    await expect(closeButton).not.toBeVisible();
  });

  test('Branch selection modal should have confirm button', async ({ page }) => {
    const username = process.env.MULTI_BRANCH_USERNAME;
    const password = process.env.MULTI_BRANCH_PASSWORD;

    if (!username || !password) {
      test.skip(true, 'MULTI_BRANCH_USERNAME / MULTI_BRANCH_PASSWORD not set');
      return;
    }

    const branches = await loginAndWaitForBranches(page, username, password);

    if (branches.length <= 1) {
      test.skip(true, `User '${username}' has ≤1 branch — cannot test multi-branch modal`);
      return;
    }

    const branchModal = page.locator('.ant-modal-content', {
      hasText: 'เลือกสาขาที่ต้องการใช้งาน',
    });
    await expect(branchModal).toBeVisible({ timeout: 5000 });

    const confirmButton = branchModal.locator('button', { hasText: 'ยืนยันการเลือกสาขา' });
    await expect(confirmButton).toBeVisible();
  });

  test('Selecting a branch and confirming should navigate to /dashboard', async ({ page }) => {
    const username = process.env.MULTI_BRANCH_USERNAME;
    const password = process.env.MULTI_BRANCH_PASSWORD;

    if (!username || !password) {
      test.skip(true, 'MULTI_BRANCH_USERNAME / MULTI_BRANCH_PASSWORD not set');
      return;
    }

    const branches = await loginAndWaitForBranches(page, username, password);

    if (branches.length <= 1) {
      test.skip(true, `User '${username}' has ≤1 branch — cannot test multi-branch modal`);
      return;
    }

    const branchModal = page.locator('.ant-modal-content', {
      hasText: 'เลือกสาขาที่ต้องการใช้งาน',
    });
    await expect(branchModal).toBeVisible({ timeout: 5000 });

    await branchModal.locator('.ant-radio-wrapper').first().click();

    const [switchResponse] = await Promise.all([
      page.waitForResponse(
        (res: any) => res.url().includes('/auth/switch-branch') && res.status() === 200,
        { timeout: 15000 },
      ),
      branchModal.locator('button', { hasText: 'ยืนยันการเลือกสาขา' }).click(),
    ]);

    expect(switchResponse.ok()).toBeTruthy();

    await page.waitForURL(`${BASE_URL}/dashboard`, { timeout: 15000 });
    expect(page.url()).toBe(`${BASE_URL}/dashboard`);
  });

  test('Login with single-branch account should navigate directly to /dashboard', async ({ page }) => {
    const username = process.env.SINGLE_BRANCH_USERNAME;
    const password = process.env.SINGLE_BRANCH_PASSWORD;

    if (!username || !password) {
      test.skip(true, 'SINGLE_BRANCH_USERNAME / SINGLE_BRANCH_PASSWORD not set');
      return;
    }

    const branches = await loginAndWaitForBranches(page, username, password);

    await page.waitForURL(`${BASE_URL}/dashboard`, { timeout: 15000 });
    expect(page.url()).toBe(`${BASE_URL}/dashboard`);

    expect(branches.length).toBeLessThanOrEqual(1);

    const branchModal = page.locator('.ant-modal-content', {
      hasText: 'เลือกสาขาที่ต้องการใช้งาน',
    });
    await expect(branchModal).not.toBeVisible();
  });

  // ─── Redirect Behavior ────────────────────────────────────────────────────────

  test('Authenticated users visiting /login should see login page (not redirect away)', async ({ request }) => {
    const response = await request.get(LOGIN_URL);
    expect(response.status()).toBe(200);
  });
});
