import { test, expect, Page } from '@playwright/test';

/**
 * nks-backend — /facebook_page Page E2E Tests
 *
 * ใช้ SINGLE_BRANCH_USERNAME (admin) ซึ่งควรมีสิทธิ์ครบทุก permission
 * ถ้าต้องการทดสอบ multi-branch ให้ใช้ MULTI_BRANCH_USERNAME แทน
 */

const BASE_URL = process.env.BACKEND_BASE_URL || 'http://localhost:3000';
const FACEBOOK_PAGE_URL = `${BASE_URL}/facebook_page`;

// ─── Auth helper ──────────────────────────────────────────────────────────────

/**
 * Login แล้วรอ navigation ให้เสร็จก่อน navigate ไปหน้าที่ต้องการ
 * รองรับทั้ง single-branch และ multi-branch
 */
async function loginAndNavigateTo(page: Page, path: string) {
  const username = process.env.SINGLE_BRANCH_USERNAME || process.env.MULTI_BRANCH_USERNAME;
  const password = process.env.SINGLE_BRANCH_PASSWORD || process.env.MULTI_BRANCH_PASSWORD;

  if (!username || !password) {
    test.skip(true, 'No credentials configured (SINGLE_BRANCH_USERNAME / MULTI_BRANCH_USERNAME)');
    return;
  }

  await page.goto(`${BASE_URL}/login`);
  await page.locator('input[id="username"]').fill(username);
  await page.locator('input[id="password"]').fill(password);

  const [, branchesRes] = await Promise.all([
    page
      .waitForResponse((res) => res.url().includes('/auth/login') && res.status() === 200, {
        timeout: 15000,
      })
      .catch(() => null),
    page
      .waitForResponse((res) => res.url().includes('/auth/branches') && res.status() === 200, {
        timeout: 15000,
      })
      .catch(() => null),
    page.locator('button[type="submit"]').click(),
  ]);

  const afterClickUrl = page.url();
  if (afterClickUrl.includes('/login') && !branchesRes) {
    throw new Error(
      `Login failed — page is still at "${afterClickUrl}". ` +
        `Check SINGLE_BRANCH_USERNAME / SINGLE_BRANCH_PASSWORD and that the backend is reachable at ${BASE_URL}.`,
    );
  }

  if (branchesRes) {
    const data = await branchesRes.json().catch(() => ({}));
    const branches: Array<{ branch_id: number }> = data.branches ?? [];

    if (branches.length > 1) {
      const modal = page.locator('.ant-modal-content', {
        hasText: 'เลือกสาขาที่ต้องการใช้งาน',
      });
      if (await modal.isVisible({ timeout: 5000 }).catch(() => false)) {
        await page.locator('.ant-modal-content .ant-radio-wrapper').first().click();
        await Promise.all([
          page.waitForResponse(
            (res) => res.url().includes('/auth/switch-branch') && res.status() === 200,
            { timeout: 15000 },
          ),
          page.locator('.ant-modal-content button', { hasText: 'ยืนยันการเลือกสาขา' }).click(),
        ]);
      }
    }
  }

  await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 15000 });
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});

  await Promise.all([
    page.waitForResponse((res) => res.url().includes('/menu') && res.status() === 200, {
      timeout: 15000,
    }).catch(() => {}),
    page.goto(path),
  ]);

  await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 10000 });
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
}

/**
 * รอให้ตาราง facebook page โหลดข้อมูลเสร็จ (spinner หาย)
 */
async function waitForTableReady(page: Page) {
  await expect(page.locator('.ant-spin-spinning').first()).not.toBeVisible({ timeout: 15000 });
  await expect(page.locator('.ant-table')).toBeVisible({ timeout: 10000 });
}

// ─── Tests ────────────────────────────────────────────────────────────────────

test.describe('nks-backend /facebook_page', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async ({ page }) => {
    await loginAndNavigateTo(page, FACEBOOK_PAGE_URL);
  });

  // ─── Page Load ─────────────────────────────────────────────────────────────

  test('Facebook Page page should load with status 200', async ({ request }) => {
    const response = await request.get(FACEBOOK_PAGE_URL);
    expect(response.status()).toBe(200);
  });

  test('Facebook Page page should display page heading', async ({ page }) => {
    await expect(page.locator('h2', { hasText: 'ข้อมูลเพจ Facebook' })).toBeVisible();
  });

  // ─── Table ─────────────────────────────────────────────────────────────────

  test('Facebook Page table should be present', async ({ page }) => {
    await expect(page.locator('.ant-table')).toBeVisible();
  });

  test('Table should show pagination or empty state', async ({ page }) => {
    const pagination = page.locator('.ant-pagination');
    const noData = page.locator('.ant-empty-description', { hasText: 'No data' });

    if (await pagination.count()) {
      await expect(pagination).toBeVisible();
    } else {
      await expect(noData).toBeVisible();
    }
  });

  test('Table should render after loading finishes', async ({ page }) => {
    await waitForTableReady(page);
  });

  test('Table columns should include required headers', async ({ page }) => {
    for (const col of ['Page Facebook ID', 'ชื่อเพจ Facebook', 'ขนส่ง', 'สถานะข้อมูล', 'จัดการ']) {
      await expect(page.locator('.ant-table-thead', { hasText: col })).toBeVisible();
    }
  });

  // ─── Filters ───────────────────────────────────────────────────────────────

  test('Status filter buttons should be present', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'ทั้งหมด', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'ใช้งาน', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'ไม่ใช้งาน', exact: true })).toBeVisible();
  });

  test('Clicking status filter should reload table data', async ({ page }) => {
    await page.getByRole('button', { name: 'ใช้งาน', exact: true }).click();
    await expect(page.locator('.ant-spin-spinning').first()).not.toBeVisible({ timeout: 10000 });
  });

  test('Search input should accept text', async ({ page }) => {
    const input = page.locator('input[placeholder="ค้นหาชื่อเพจ Facebook หรือ Page Facebook ID"]');
    await input.fill('Facebook');
    await expect(input).toHaveValue('Facebook');
  });

  test('Search button should trigger search and clear spinner', async ({ page }) => {
    await page.locator('input[placeholder="ค้นหาชื่อเพจ Facebook หรือ Page Facebook ID"]').fill('ทดสอบ');
    await page.locator('button', { hasText: 'ค้นหา' }).click();
    await expect(page.locator('.ant-spin-spinning').first()).not.toBeVisible({ timeout: 10000 });
  });

  test('Reset button should clear search input', async ({ page }) => {
    const input = page.locator('input[placeholder="ค้นหาชื่อเพจ Facebook หรือ Page Facebook ID"]');
    await input.fill('ทดสอบ');

    await page.locator('button', { hasText: 'รีเซ็ต' }).click();

    await expect(input).toHaveValue('');
  });

  // ─── Row Selection ─────────────────────────────────────────────────────────

  test('Bulk delete button should be disabled when no rows selected', async ({ page }) => {
    const btn = page.locator('button', { hasText: 'ลบรายการที่เลือก' });
    await expect(btn).toBeDisabled();
  });

  // ─── Add Facebook Page ─────────────────────────────────────────────────────

  test('Add button should be visible and open modal when enabled', async ({ page }) => {
    const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });
    await expect(addBtn).toBeVisible();

    if (await addBtn.isDisabled()) {
      test.skip(true, 'User does not have can_create permission');
      return;
    }

    await addBtn.click();

    const modal = page.locator('.ant-modal-content');
    await expect(modal).toBeVisible();
    await expect(modal.locator('.ant-modal-title', { hasText: 'เพิ่มข้อมูลเพจ Facebook' })).toBeVisible();
  });

  test('Add modal should contain required form fields', async ({ page }) => {
    const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

    if (await addBtn.isDisabled()) {
      test.skip(true, 'User does not have can_create permission');
      return;
    }

    await addBtn.click();

    const modal = page.locator('.ant-modal-content');
    await expect(modal).toBeVisible();

    await expect(modal.locator('input[placeholder="กรุณากรอก Page Facebook ID"]')).toBeVisible();
    await expect(modal.locator('input[placeholder="กรุณากรอกชื่อเพจ Facebook"]')).toBeVisible();
    await expect(modal.locator('.ant-select').first()).toBeVisible();
  });

  test('Submitting empty add form should show validation errors', async ({ page }) => {
    const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

    if (await addBtn.isDisabled()) {
      test.skip(true, 'User does not have can_create permission');
      return;
    }

    await addBtn.click();

    const modal = page.locator('.ant-modal-content');
    await expect(modal).toBeVisible();

    await modal.locator('button', { hasText: 'บันทึก' }).click();

    await expect(modal.locator('text=กรุณากรอก Page Facebook ID')).toBeVisible();
    await expect(modal.locator('text=กรุณากรอกชื่อเพจ Facebook')).toBeVisible();
  });
});
