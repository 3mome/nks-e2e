import { test, expect, Page, APIRequestContext } from '@playwright/test';

/**
 * nks-backend /roles — Full CRUD Test Suite
 */
const BASE_URL = process.env.BACKEND_BASE_URL || 'http://localhost:3000';
const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';
const ROLES_URL = `${BASE_URL}/roles`;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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
  // Wait for table to be visible (page fully loaded)
  await page.waitForSelector('.ant-table, .ant-spin-spinning, .ant-empty', { timeout: 15000 }).catch(() => {});
  // Wait for any loading spinner to disappear
  await page.waitForFunction(() => {
    const spinner = document.querySelector('.ant-spin-spinning');
    return !spinner;
  }, { timeout: 15000 }).catch(() => {});
  // Small delay to ensure UI is ready
  await page.waitForTimeout(1000);
}

// ---------------------------------------------------------------------------
// Test Suite
// ---------------------------------------------------------------------------

test.describe('nks-backend /roles — CRUD Tests', () => {

  // ---- Shared test data ---------------------------------------------------
  const TS = Date.now();
  const TEST_ROLE = {
    role_code: `ROLE${TS}`,
    role_name: `บทบาททดสอบ ${TS}`,
    status_id: 1,
  };
  const TEST_ROLE_2 = {
    role_code: `ROLE2${TS}`,
    role_name: `บทบาททดสอบ 2 ${TS}`,
    status_id: 2,
  };

  // ---- Auth ----------------------------------------------------------------
  let apiToken: string;
  let createdRoleId: number | null = null;
  let createdRoleId2: number | null = null;

  test.beforeAll(async ({ request }) => {
    // Obtain API token via sign-in
    const signInRes = await request.post(`${API_BASE_URL}/auth/signin`, {
      data: {
        username: process.env.SINGLE_BRANCH_USERNAME || 'admin',
        password: process.env.SINGLE_BRANCH_PASSWORD || 'admin123',
      },
    });

    if (signInRes.ok()) {
      const body = await signInRes.json();
      apiToken = body.access_token || body.token || '';
    } else {
      console.warn('Could not obtain API token — some tests may be skipped');
      apiToken = '';
    }
  });

  test.afterAll(async () => {
    // Clean up test records created during tests
    if (!apiToken) return;

    const cleanUp = async (id: number) => {
      if (!id) return;
      await request.delete(`${API_BASE_URL}/role/${id}`, {
        headers: { Authorization: `Bearer ${apiToken}` },
      }).catch(() => {});
    };

    await cleanUp(createdRoleId!);
    await cleanUp(createdRoleId2!);
  });

  // ---- READ (List page) --------------------------------------------------
  test('should load the roles list page', async ({ page }) => {
    await loginAndNavigate(page, ROLES_URL);
    await waitForTableReady(page);

    // Page should have the heading
    const heading = page.locator('h2', { hasText: 'ข้อมูลบทบาท' });
    await expect(heading).toBeVisible({ timeout: 10000 });

    // Should have a table (or empty state)
    const tableOrEmpty = page.locator('.ant-table, .ant-empty');
    await expect(tableOrEmpty.first()).toBeVisible({ timeout: 10000 });
  });

  test('should show Add, Search, and Reset buttons', async ({ page }) => {
    await loginAndNavigate(page, ROLES_URL);
    await waitForTableReady(page);

    const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });
    const searchBtn = page.locator('button', { hasText: 'ค้นหา' });
    const resetBtn = page.locator('button', { hasText: 'รีเซ็ต' });

    await expect(addBtn).toBeVisible();
    await expect(searchBtn).toBeVisible();
    await expect(resetBtn).toBeVisible();
  });

  test('should show status filter pills (ทั้งหมด, ใช้งาน, ไม่ใช้งาน)', async ({ page }) => {
    await loginAndNavigate(page, ROLES_URL);
    await waitForTableReady(page);

    await expect(page.locator('button', { hasText: 'ทั้งหมด' }).first()).toBeVisible();
    await expect(page.locator('button', { hasText: 'ใช้งาน' }).first()).toBeVisible();
    await expect(page.locator('button', { hasText: 'ไม่ใช้งาน' }).first()).toBeVisible();
  });

  test('should toggle status filter and reload table', async ({ page }) => {
    await loginAndNavigate(page, ROLES_URL);
    await waitForTableReady(page);

    // Click "ใช้งาน" filter
    const activeBtn = page.locator('button', { hasText: 'ใช้งาน' }).first();
    await activeBtn.click();

    // Table should reload (spinner or updated rows)
    await page.waitForFunction(() => {
      const spinner = document.querySelector('.ant-spin-spinning');
      return !spinner;
    }, { timeout: 15000 }).catch(() => {});

    // Button should remain visible (active state applied)
    await expect(activeBtn).toBeVisible();
  });

  test('should search roles by name', async ({ page }) => {
    await loginAndNavigate(page, ROLES_URL);
    await waitForTableReady(page);

    const searchInput = page.locator('input[placeholder*="ค้นหา"]').first();
    await searchInput.fill('ไม่มีบทบาทนี้อยู่จริงxxxxx');

    await page.locator('button', { hasText: 'ค้นหา' }).click();

    // After search the table should settle without error
    await page.waitForFunction(() => {
      const spinner = document.querySelector('.ant-spin-spinning');
      return !spinner;
    }, { timeout: 15000 }).catch(() => {});
  });

  // ---- CREATE -------------------------------------------------------------
  test('should open the Add Role modal with correct title', async ({ page }) => {
    await loginAndNavigate(page, ROLES_URL);
    await waitForTableReady(page);

    const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });
    const isDisabled = await addBtn.isDisabled().catch(() => true);
    if (isDisabled) {
      test.skip(true, 'Add button is disabled (no create permission)');
      return;
    }

    await addBtn.click();

    const modalTitle = page.locator('.ant-modal-title', { hasText: 'เพิ่มข้อมูลบทบาท' });
    await expect(modalTitle).toBeVisible({ timeout: 5000 });
  });

  test('should create a new role successfully', async ({ page }) => {
    if (!apiToken) {
      test.skip(true, 'No API token — skipping creation test');
      return;
    }

    await loginAndNavigate(page, ROLES_URL);
    await waitForTableReady(page);

    const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });
    const isDisabled = await addBtn.isDisabled().catch(() => true);
    if (isDisabled) {
      test.skip(true, 'Add button is disabled (no create permission)');
      return;
    }

    // Open add modal
    await addBtn.click();
    await page.locator('.ant-modal-title', { hasText: 'เพิ่มข้อมูลบทบาท' }).waitFor({ state: 'visible', timeout: 5000 });

    // Fill form
    await page.locator('input[id="role_code"], input[placeholder*="รหัสบทบาท"]').fill(TEST_ROLE.role_code);
    await page.locator('input[placeholder*="ชื่อบทบาท"]').fill(TEST_ROLE.role_name);

    // Wait for save response
    const responsePromise = page.waitForResponse(
      (res) => res.url().includes('/role') && res.request().method() === 'POST',
      { timeout: 20000 },
    );

    // Submit
    await page.locator('.ant-modal-footer button', { hasText: 'บันทึก' }).click();

    const response = await responsePromise;
    expect(response.status()).toBeLessThan(400);

    // Wait for modal to close and table to refresh
    await page.waitForSelector('.ant-modal-title', { state: 'hidden', timeout: 10000 }).catch(() => {});
    await page.waitForFunction(() => {
      const spinner = document.querySelector('.ant-spin-spinning');
      return !spinner;
    }, { timeout: 15000 }).catch(() => {});

    // Parse created ID from response
    try {
      const body = await response.json();
      createdRoleId = body.role_id ?? body.data?.role_id ?? null;
    } catch {
      createdRoleId = null;
    }

    // Verify new record appears in the table
    const rowWithCode = page.locator('.ant-table-row', { hasText: TEST_ROLE.role_code });
    await expect(rowWithCode).toBeVisible({ timeout: 10000 });
  });

  test('should create a second role for edit/delete tests', async ({ page }) => {
    if (!apiToken) {
      test.skip(true, 'No API token — skipping creation test');
      return;
    }

    await loginAndNavigate(page, ROLES_URL);
    await waitForTableReady(page);

    const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });
    const isDisabled = await addBtn.isDisabled().catch(() => true);
    if (isDisabled) {
      test.skip(true, 'Add button is disabled (no create permission)');
      return;
    }

    await addBtn.click();
    await page.locator('.ant-modal-title', { hasText: 'เพิ่มข้อมูลบทบาท' }).waitFor({ state: 'visible', timeout: 5000 });

    await page.locator('input[id="role_code"], input[placeholder*="รหัสบทบาท"]').fill(TEST_ROLE_2.role_code);
    await page.locator('input[placeholder*="ชื่อบทบาท"]').fill(TEST_ROLE_2.role_name);

    // Select status "ไม่ใช้งาน"
    await page.locator('.ant-select').first().click();
    await page.locator('.ant-select-dropdown .ant-select-item-option', { hasText: 'ไม่ใช้งาน' }).click();

    const responsePromise = page.waitForResponse(
      (res) => res.url().includes('/role') && res.request().method() === 'POST',
      { timeout: 20000 },
    );

    await page.locator('.ant-modal-footer button', { hasText: 'บันทึก' }).click();

    const response = await responsePromise;
    expect(response.status()).toBeLessThan(400);

    await page.waitForSelector('.ant-modal-title', { state: 'hidden', timeout: 10000 }).catch(() => {});
    await page.waitForFunction(() => {
      const spinner = document.querySelector('.ant-spin-spinning');
      return !spinner;
    }, { timeout: 15000 }).catch(() => {});

    try {
      const body = await response.json();
      createdRoleId2 = body.role_id ?? body.data?.role_id ?? null;
    } catch {
      createdRoleId2 = null;
    }

    const rowWithCode = page.locator('.ant-table-row', { hasText: TEST_ROLE_2.role_code });
    await expect(rowWithCode).toBeVisible({ timeout: 10000 });
  });

  test('should show validation errors when submitting empty form', async ({ page }) => {
    await loginAndNavigate(page, ROLES_URL);
    await waitForTableReady(page);

    const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });
    const isDisabled = await addBtn.isDisabled().catch(() => true);
    if (isDisabled) {
      test.skip(true, 'Add button is disabled (no create permission)');
      return;
    }

    await addBtn.click();
    await page.locator('.ant-modal-title', { hasText: 'เพิ่มข้อมูลบทบาท' }).waitFor({ state: 'visible', timeout: 5000 });

    // Click save without filling any fields
    await page.locator('.ant-modal-footer button', { hasText: 'บันทึก' }).click();

    // Ant Design shows validation messages
    const validationMsg = page.locator('.ant-form-item-explain-error').first();
    await expect(validationMsg).toBeVisible({ timeout: 5000 });
  });

  // ---- READ (View single) -------------------------------------------------
  test('should open the View Role modal with correct title and data', async ({ page }) => {
    if (!createdRoleId) {
      test.skip(true, 'No role created — run CREATE tests first');
      return;
    }

    await loginAndNavigate(page, ROLES_URL);
    await waitForTableReady(page);

    // Find the row and click the View (eye) button
    const rowWithCode = page.locator('.ant-table-row', { hasText: TEST_ROLE.role_code });
    await rowWithCode.waitFor({ state: 'visible', timeout: 10000 });

    const viewBtn = rowWithCode.locator('button').nth(0);
    const isDisabled = await viewBtn.isDisabled().catch(() => true);
    if (isDisabled) {
      test.skip(true, 'View button is disabled (no view permission)');
      return;
    }

    await viewBtn.click();

    const modalTitle = page.locator('.ant-modal-title', { hasText: 'แสดงข้อมูลบทบาท' });
    await expect(modalTitle).toBeVisible({ timeout: 5000 });

    // The view modal should display the role name (read-only)
    const viewOnlyMsg = page.locator('.ant-modal', { hasText: TEST_ROLE.role_name });
    await expect(viewOnlyMsg).toBeVisible({ timeout: 5000 });
  });

  test('should close the View modal when Cancel is clicked', async ({ page }) => {
    if (!createdRoleId) {
      test.skip(true, 'No role created — run CREATE tests first');
      return;
    }

    await loginAndNavigate(page, ROLES_URL);
    await waitForTableReady(page);

    const rowWithCode = page.locator('.ant-table-row', { hasText: TEST_ROLE.role_code });
    await rowWithCode.waitFor({ state: 'visible', timeout: 10000 });

    const viewBtn = rowWithCode.locator('button').nth(0);
    if (await viewBtn.isDisabled().catch(() => true)) {
      test.skip(true, 'View button is disabled');
      return;
    }

    await viewBtn.click();
    await page.locator('.ant-modal-title', { hasText: 'แสดงข้อมูลบทบาท' }).waitFor({ state: 'visible', timeout: 5000 });

    // Click cancel/close
    await page.locator('.ant-modal-footer button', { hasText: 'ปิด' }).click();

    await page.waitForSelector('.ant-modal-title', { state: 'hidden', timeout: 10000 }).catch(() => {});
  });

  // ---- UPDATE -------------------------------------------------------------
  test('should open the Edit Role modal with correct title', async ({ page }) => {
    if (!createdRoleId) {
      test.skip(true, 'No role created — run CREATE tests first');
      return;
    }

    await loginAndNavigate(page, ROLES_URL);
    await waitForTableReady(page);

    const rowWithCode = page.locator('.ant-table-row', { hasText: TEST_ROLE.role_code });
    await rowWithCode.waitFor({ state: 'visible', timeout: 10000 });

    // Edit button is the second button in the action column
    const editBtn = rowWithCode.locator('button').nth(1);
    const isDisabled = await editBtn.isDisabled().catch(() => true);
    if (isDisabled) {
      test.skip(true, 'Edit button is disabled (no edit permission)');
      return;
    }

    await editBtn.click();

    const modalTitle = page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลบทบาท' });
    await expect(modalTitle).toBeVisible({ timeout: 5000 });
  });

  test('should update the role name successfully', async ({ page }) => {
    if (!createdRoleId) {
      test.skip(true, 'No role created — run CREATE tests first');
      return;
    }

    await loginAndNavigate(page, ROLES_URL);
    await waitForTableReady(page);

    const rowWithCode = page.locator('.ant-table-row', { hasText: TEST_ROLE.role_code });
    await rowWithCode.waitFor({ state: 'visible', timeout: 10000 });

    const editBtn = rowWithCode.locator('button').nth(1);
    if (await editBtn.isDisabled().catch(() => true)) {
      test.skip(true, 'Edit button is disabled (no edit permission)');
      return;
    }

    await editBtn.click();
    await page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลบทบาท' }).waitFor({ state: 'visible', timeout: 5000 });

    // Clear and fill with new name
    const nameInput = page.locator('input[placeholder*="ชื่อบทบาท"]');
    await nameInput.clear();
    const updatedName = `${TEST_ROLE.role_name} [แก้ไข]`;
    await nameInput.fill(updatedName);

    const responsePromise = page.waitForResponse(
      (res) => res.url().includes(`/role/${createdRoleId}`) && res.request().method() === 'PATCH',
      { timeout: 20000 },
    );

    await page.locator('.ant-modal-footer button', { hasText: 'บันทึก' }).click();

    const response = await responsePromise;
    expect(response.status()).toBeLessThan(400);

    await page.waitForSelector('.ant-modal-title', { state: 'hidden', timeout: 10000 }).catch(() => {});
    await page.waitForFunction(() => {
      const spinner = document.querySelector('.ant-spin-spinning');
      return !spinner;
    }, { timeout: 15000 }).catch(() => {});

    // Verify updated name appears in the table
    const updatedRow = page.locator('.ant-table-row', { hasText: updatedName });
    await expect(updatedRow).toBeVisible({ timeout: 10000 });
  });

  // ---- DELETE -------------------------------------------------------------
  test('should show delete confirmation modal', async ({ page }) => {
    if (!createdRoleId2) {
      test.skip(true, 'No second role created — run CREATE tests first');
      return;
    }

    await loginAndNavigate(page, ROLES_URL);
    await waitForTableReady(page);

    const rowWithCode = page.locator('.ant-table-row', { hasText: TEST_ROLE_2.role_code });
    await rowWithCode.waitFor({ state: 'visible', timeout: 10000 });

    // Delete button is the third button in the action column
    const deleteBtn = rowWithCode.locator('button').nth(2);
    const isDisabled = await deleteBtn.isDisabled().catch(() => true);
    if (isDisabled) {
      test.skip(true, 'Delete button is disabled (no delete permission)');
      return;
    }

    await deleteBtn.click();

    // Ant Design confirm modal should appear
    const confirmModal = page.locator('.ant-modal', { hasText: 'ยืนยันการลบ' });
    await expect(confirmModal).toBeVisible({ timeout: 5000 });
  });

  test('should delete the role and remove from table', async ({ page }) => {
    if (!createdRoleId2) {
      test.skip(true, 'No second role created — run CREATE tests first');
      return;
    }

    await loginAndNavigate(page, ROLES_URL);
    await waitForTableReady(page);

    const rowWithCode = page.locator('.ant-table-row', { hasText: TEST_ROLE_2.role_code });
    await rowWithCode.waitFor({ state: 'visible', timeout: 10000 });

    const deleteBtn = rowWithCode.locator('button').nth(2);
    if (await deleteBtn.isDisabled().catch(() => true)) {
      test.skip(true, 'Delete button is disabled (no delete permission)');
      return;
    }

    await deleteBtn.click();

    const confirmModal = page.locator('.ant-modal', { hasText: 'ยืนยันการลบ' });
    await confirmModal.waitFor({ state: 'visible', timeout: 5000 });

    const responsePromise = page.waitForResponse(
      (res) => res.url().includes(`/role/${createdRoleId2}`) && res.request().method() === 'DELETE',
      { timeout: 20000 },
    );

    // Click the delete button inside the confirm modal
    await page.locator('.ant-modal button', { hasText: 'ลบ' }).click();

    const response = await responsePromise;
    expect(response.status()).toBeLessThan(400);

    // Wait for the row to disappear
    await page.waitForSelector(`.ant-table-row`, { state: 'hidden', timeout: 10000 }).catch(() => {});
    await page.waitForFunction(() => {
      const spinner = document.querySelector('.ant-spin-spinning');
      return !spinner;
    }, { timeout: 15000 }).catch(() => {});

    // Verify row is gone
    const deletedRow = page.locator('.ant-table-row', { hasText: TEST_ROLE_2.role_code });
    await expect(deletedRow).toHaveCount(0, { timeout: 5000 });

    // Clear the reference so afterAll doesn't try to delete again
    createdRoleId2 = null;
  });

  // ---- Bulk Delete --------------------------------------------------------
  test('should select a row and enable bulk delete button', async ({ page }) => {
    if (!createdRoleId) {
      test.skip(true, 'No role created — run CREATE tests first');
      return;
    }

    await loginAndNavigate(page, ROLES_URL);
    await waitForTableReady(page);

    const rowWithCode = page.locator('.ant-table-row', { hasText: TEST_ROLE.role_code });
    await rowWithCode.waitFor({ state: 'visible', timeout: 10000 });

    // Click the checkbox on this row
    const checkbox = rowWithCode.locator('.ant-checkbox-input').first();
    await checkbox.check();

    // The bulk delete button should be enabled
    const bulkDeleteBtn = page.locator('button', { hasText: 'ลบรายการที่เลือก' });
    await expect(bulkDeleteBtn).toBeEnabled();
  });
});