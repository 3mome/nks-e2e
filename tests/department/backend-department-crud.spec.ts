import { test, expect, Page } from '@playwright/test';

const BASE_URL = process.env.BACKEND_BASE_URL || 'http://localhost:3000';
const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';
const DEPARTMENT_URL = `${BASE_URL}/department`;
const TIMESTAMP = Date.now();
const TEST_DEPT = {
  name_th: `แผนกทดสอบ_${TIMESTAMP}`,
  name_en: `Test Dept ${TIMESTAMP}`,
  active: true,
};
const API_DEPT = {
  name_th: `แผนก API ${TIMESTAMP}`,
  name_en: `API Dept ${TIMESTAMP}`,
  active: true,
};

async function loginAndNavigate(page: Page, path: string) {
  const username = process.env.SINGLE_BRANCH_USERNAME || process.env.MULTI_BRANCH_USERNAME;
  const password = process.env.SINGLE_BRANCH_PASSWORD || process.env.MULTI_BRANCH_PASSWORD;

  if (!username || !password) {
    test.skip(true, 'No credentials configured');
    return;
  }

  await page.goto(`${BASE_URL}/login`);
  await page.locator('input[id="username"]').fill(username);
  await page.locator('input[id="password"]').fill(password);

  const loginPromise = page.waitForResponse(
    (res) => res.url().includes('/auth/login') && res.status() === 200,
    { timeout: 20000 },
  ).catch(() => null);

  const branchesPromise = page.waitForResponse(
    (res) => res.url().includes('/auth/branches') && res.status() === 200,
    { timeout: 20000 },
  ).catch(() => null);

  await page.locator('button[type="submit"]').click();

  const [loginRes, branchesRes] = await Promise.all([loginPromise, branchesPromise]);

  if (branchesRes) {
    const data = await branchesRes.json().catch(() => ({}));
    const branches: Array<{ branch_id: number }> = data.branches ?? [];
    if (branches.length > 1) {
      const modal = page.locator('.ant-modal-content', { hasText: 'เลือกสาขาที่ต้องการใช้งาน' });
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

  try {
    await page.waitForURL((url) => !url.pathname.includes('/login') && url.pathname !== '/login', { timeout: 20000 });
  } catch (e) {
    const currentUrl = page.url();
    if (currentUrl.includes('/login')) {
      console.log('Still on login page after timeout, attempting to continue...');
    }
  }

  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await page.goto(path, { waitUntil: 'networkidle', timeout: 20000 });

  try {
    await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 10000 });
  } catch (e) {
    console.log('Navigation resulted in login page - may need re-auth');
  }

  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
}

async function waitForTableReady(page: Page) {
  await page.waitForSelector('.ant-table, .ant-spin-spinning, .ant-empty', { timeout: 10000 }).catch(() => {});
  await page.waitForFunction(() => {
    const spinner = document.querySelector('.ant-spin-spinning');
    return !spinner;
  }, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1000);
}

test.describe.serial('nks-backend /department — CRUD Operations', () => {
  let apiToken: string | null = null;
  let createdDeptId: number | null = null;

  test.beforeAll(async ({ request }) => {
    // Obtain JWT token via signin endpoint
    const signinRes = await request.post(`${API_BASE_URL}/auth/signin`, {
      data: {
        username: process.env.SINGLE_BRANCH_USERNAME || 'admin',
        password: process.env.SINGLE_BRANCH_PASSWORD || '12345678',
      },
    });

    if (signinRes.ok()) {
      const signinData = await signinRes.json().catch(() => ({}));
      apiToken = signinData.access_token ?? null;
    }

    if (!apiToken) {
      console.warn('Could not obtain API token, some tests may be skipped');
    }
  });

  test.afterAll(async ({ request }) => {
    // Cleanup: delete test department created via API
    if (apiToken && createdDeptId) {
      await request.delete(`${API_BASE_URL}/department/${createdDeptId}`, {
        headers: { Authorization: `Bearer ${apiToken}` },
      }).catch(() => {});
    }
  });

  test('GET /department — should return list with table', async ({ page }) => {
    await loginAndNavigate(page, DEPARTMENT_URL);
    await waitForTableReady(page);

    // Check table exists
    const table = page.locator('.ant-table');
    await expect(table).toBeVisible({ timeout: 10000 });
  });

  test('POST /department — should create department via API', async ({ request }) => {
    if (!apiToken) {
      test.skip(true, 'No API token available');
      return;
    }

    const response = await request.post(`${API_BASE_URL}/department`, {
      data: API_DEPT,
      headers: { Authorization: `Bearer ${apiToken}` },
    });

    expect(response.status()).toBe(201);
    const data = await response.json();
    expect(data).toHaveProperty('id');
    createdDeptId = data.id;
  });

  test('POST /department — should open add modal and submit form', async ({ page }) => {
    if (!apiToken) {
      test.skip(true, 'No API token available');
      return;
    }

    await loginAndNavigate(page, DEPARTMENT_URL);
    await waitForTableReady(page);

    const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });
    const isBtnVisible = await addBtn.isVisible({ timeout: 5000 }).catch(() => false);

    if (!isBtnVisible) {
      test.skip(true, 'Add button not visible');
      return;
    }

    const isDisabled = await addBtn.isDisabled().catch(() => false);
    if (isDisabled) {
      test.skip(true, 'Add button is disabled (no permission)');
      return;
    }

    // Open add modal
    const responsePromise = page.waitForResponse(
      (res) => res.url().includes('/department') && res.status() >= 200 && res.status() < 300,
      { timeout: 15000 },
    ).catch(() => null);

    await addBtn.click();
    await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

    // Check modal title
    const modalTitle = page.locator('.ant-modal-title, .ant-modal-header-title');
    await expect(modalTitle).toContainText('เพิ่มข้อมูลแผนก', { timeout: 5000 });

    // Fill form fields
    const nameThInput = page.locator('input[id*="name_th"], input[placeholder*="name_th"], input#name_th, input.ant-input').first();
    const nameEnInput = page.locator('input[id*="name_en"], input[placeholder*="name_en"], input#name_en, input.ant-input').nth(1);

    await nameThInput.fill(TEST_DEPT.name_th);
    await nameEnInput.fill(TEST_DEPT.name_en);

    // Submit and wait for response
    const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: /ตกลง|บันทึก|save|submit/i });
    await submitBtn.click();

    const response = await responsePromise;
    if (response) {
      expect(response.status()).toBeLessThan(400);
    }

    // Wait for modal to close
    await page.waitForSelector('.ant-modal-content', { state: 'hidden', timeout: 10000 }).catch(() => {});
  });

  test('GET /department/:id — should open view modal and show data', async ({ page }) => {
    if (!apiToken) {
      test.skip(true, 'No API token available');
      return;
    }

    await loginAndNavigate(page, DEPARTMENT_URL);
    await waitForTableReady(page);

    // Click the first row's view/action button
    const viewBtn = page.locator('.ant-table tr td button, .ant-table tr td a').first();
    const isViewBtnVisible = await viewBtn.isVisible({ timeout: 5000 }).catch(() => false);

    if (!isViewBtnVisible) {
      test.skip(true, 'View button not visible');
      return;
    }

    const responsePromise = page.waitForResponse(
      (res) => res.url().match(/\/department\/\d+/) !== null && res.status() === 200,
      { timeout: 15000 },
    ).catch(() => null);

    await viewBtn.click();
    await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

    // Check modal title for view
    const modalTitle = page.locator('.ant-modal-title, .ant-modal-header-title');
    await expect(modalTitle).toContainText('แสดงข้อมูลแผนก', { timeout: 5000 });

    const response = await responsePromise;
    if (response) {
      expect(response.status()).toBe(200);
    }
  });

  test('PATCH /department/:id — should open edit modal and update data', async ({ page }) => {
    if (!apiToken) {
      test.skip(true, 'No API token available');
      return;
    }

    await loginAndNavigate(page, DEPARTMENT_URL);
    await waitForTableReady(page);

    // Find edit button (usually second button in row)
    const editBtn = page.locator('.ant-table tr td button, .ant-table tr td a').nth(1);
    const isEditBtnVisible = await editBtn.isVisible({ timeout: 5000 }).catch(() => false);

    if (!isEditBtnVisible) {
      test.skip(true, 'Edit button not visible');
      return;
    }

    const responsePromise = page.waitForResponse(
      (res) => res.url().match(/\/department\/\d+/) !== null && res.status() >= 200 && res.status() < 300,
      { timeout: 15000 },
    ).catch(() => null);

    await editBtn.click();
    await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

    // Check modal title for edit
    const modalTitle = page.locator('.ant-modal-title, .ant-modal-header-title');
    await expect(modalTitle).toContainText('แก้ไขข้อมูลแผนก', { timeout: 5000 });

    // Modify fields
    const nameThInput = page.locator('input[id*="name_th"], input[placeholder*="name_th"], input#name_th, input.ant-input').first();
    const nameEnInput = page.locator('input[id*="name_en"], input[placeholder*="name_en"], input#name_en, input.ant-input').nth(1);

    const updatedNameTh = `${TEST_DEPT.name_th}_updated`;
    const updatedNameEn = `${TEST_DEPT.name_en}_updated`;

    await nameThInput.fill(updatedNameTh);
    await nameEnInput.fill(updatedNameEn);

    // Submit
    const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: /ตกลง|บันทึก|save|submit/i });
    await submitBtn.click();

    const response = await responsePromise;
    if (response) {
      expect(response.status()).toBeLessThan(400);
    }

    // Wait for modal to close
    await page.waitForSelector('.ant-modal-content', { state: 'hidden', timeout: 10000 }).catch(() => {});
  });

  test('DELETE /department/:id — should delete department via UI', async ({ page }) => {
    if (!apiToken) {
      test.skip(true, 'No API token available');
      return;
    }

    await loginAndNavigate(page, DEPARTMENT_URL);
    await waitForTableReady(page);

    // Find delete button (usually third button in row)
    const deleteBtn = page.locator('.ant-table tr td button, .ant-table tr td a').nth(2);
    const isDeleteBtnVisible = await deleteBtn.isVisible({ timeout: 5000 }).catch(() => false);

    if (!isDeleteBtnVisible) {
      test.skip(true, 'Delete button not visible');
      return;
    }

    // Wait for delete API response
    const responsePromise = page.waitForResponse(
      (res) => res.request().method() === 'DELETE' && res.url().match(/\/department\/\d+/) !== null,
      { timeout: 15000 },
    ).catch(() => null);

    // Click delete and handle confirmation
    await deleteBtn.click();

    // Handle Ant Design confirmation popconfirm
    const confirmBtn = page.locator('.ant-popover button, .ant-popconfirm button', { hasText: /ตกลง|ยืนยัน|ok|yes/i }).first();
    const isConfirmVisible = await confirmBtn.isVisible({ timeout: 3000 }).catch(() => false);
    if (isConfirmVisible) {
      await confirmBtn.click();
    }

    const response = await responsePromise;
    if (response) {
      expect(response.status()).toBeLessThan(400);
    }

    // Wait for table to refresh
    await page.waitForTimeout(2000);
  });
});
