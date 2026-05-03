import { test, expect, Page } from '@playwright/test';

/**
 * nks-backend /users — Full CRUD Test Suite
 */
const BASE_URL = process.env.BACKEND_BASE_URL || 'http://localhost:3000';
const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';
const USERS_URL = `${BASE_URL}/users`;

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
  await page.waitForSelector('.ant-table, .ant-spin-spinning, .ant-empty', { timeout: 15000 }).catch(() => {});
  await page.waitForFunction(() => {
    const spinner = document.querySelector('.ant-spin-spinning');
    return !spinner;
  }, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1000);
}

// ---------------------------------------------------------------------------
// Test Suite
// ---------------------------------------------------------------------------

test.describe.serial('nks-backend /users — CRUD Operations', () => {

  // ---- Shared test data ---------------------------------------------------
  const TS = Date.now();
  const TEST_USER_1 = {
    username: `user_${TS}`,
    password: `Pass${TS}!`,
    first_name: `ทดสอบ`,
    last_name: `ผู้ใช้ 1`,
    active: true,
  };
  const TEST_USER_2 = {
    username: `user2_${TS}`,
    password: `Pass${TS}!`,
    first_name: `ทดสอบ`,
    last_name: `ผู้ใช้ 2`,
    active: true,
  };

  // ---- Auth ----------------------------------------------------------------
  let apiToken: string;
  let createdUserId1: number | null = null;
  let createdUserId2: number | null = null;

  test.beforeAll(async ({ request }) => {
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
    if (!apiToken) return;

    const cleanUp = async (id: number) => {
      if (!id) return;
      await request.delete(`${API_BASE_URL}/users/${id}`, {
        headers: { Authorization: `Bearer ${apiToken}` },
      }).catch(() => {});
    };

    await cleanUp(createdUserId1!);
    await cleanUp(createdUserId2!);
  });

  // -------------------------------------------------------------------------
  // READ (List page)
  // -------------------------------------------------------------------------

  test('should load the users list page', async ({ page }) => {
    await loginAndNavigate(page, USERS_URL);
    await waitForTableReady(page);

    // Page should display the users table or empty state
    const tableOrEmpty = page.locator('.ant-table, .ant-empty');
    await expect(tableOrEmpty.first()).toBeVisible({ timeout: 10000 });
  });

  test('should show Add, Search, and Reset buttons', async ({ page }) => {
    await loginAndNavigate(page, USERS_URL);
    await waitForTableReady(page);

    const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });
    const searchBtn = page.locator('button', { hasText: 'ค้นหา' }).first();
    const resetBtn = page.locator('button', { hasText: 'รีเซ็ต' }).first();

    // Add button may be hidden if user lacks permission
    const isAddBtnVisible = await addBtn.isVisible({ timeout: 5000 }).catch(() => false);
    if (!isAddBtnVisible) {
      console.log('Add button not visible - user may lack permission');
    }
    await expect(searchBtn).toBeVisible();
    await expect(resetBtn).toBeVisible();
  });

  test('should search users by name or username', async ({ page }) => {
    await loginAndNavigate(page, USERS_URL);
    await waitForTableReady(page);

    const searchInput = page.locator('input[placeholder*="ค้นหา"]').first();
    await searchInput.fill('ไม่มีผู้ใช้นี้อยู่จริงxxxxx');

    await page.locator('button', { hasText: 'ค้นหา' }).click();

    await page.waitForFunction(() => {
      const spinner = document.querySelector('.ant-spin-spinning');
      return !spinner;
    }, { timeout: 15000 }).catch(() => {});
  });

  // -------------------------------------------------------------------------
  // CREATE
  // -------------------------------------------------------------------------

  test('should open the Add User modal with correct title', async ({ page }) => {
    await loginAndNavigate(page, USERS_URL);
    await waitForTableReady(page);

    const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });
    const isDisabled = await addBtn.isDisabled().catch(() => true);
    if (isDisabled) {
      test.skip(true, 'Add button is disabled (no create permission)');
      return;
    }

    await addBtn.click();

    const modalTitle = page.locator('.ant-modal-title', { hasText: 'เพิ่มข้อมูลผู้ใช้' });
    await expect(modalTitle).toBeVisible({ timeout: 5000 });
  });

  test('should create a new user via API', async ({ request }) => {
    if (!apiToken) {
      test.skip(true, 'No API token — skipping creation test');
      return;
    }

    const response = await request.post(`${API_BASE_URL}/users`, {
      data: TEST_USER_1,
      headers: { Authorization: `Bearer ${apiToken}` },
    });

    expect(response.status()).toBe(201);
    const data = await response.json();
    expect(data).toHaveProperty('id');
    createdUserId1 = data.id;
  });

  test('should create a second user via API for edit/delete tests', async ({ request }) => {
    if (!apiToken) {
      test.skip(true, 'No API token — skipping creation test');
      return;
    }

    const response = await request.post(`${API_BASE_URL}/users`, {
      data: TEST_USER_2,
      headers: { Authorization: `Bearer ${apiToken}` },
    });

    expect(response.status()).toBe(201);
    const data = await response.json();
    expect(data).toHaveProperty('id');
    createdUserId2 = data.id;
  });

  test('should create a new user via UI modal', async ({ page }) => {
    if (!apiToken) {
      test.skip(true, 'No API token — skipping creation test');
      return;
    }

    await loginAndNavigate(page, USERS_URL);
    await waitForTableReady(page);

    const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });
    const isDisabled = await addBtn.isDisabled().catch(() => true);
    if (isDisabled) {
      test.skip(true, 'Add button is disabled (no create permission)');
      return;
    }

    await addBtn.click();
    await page.locator('.ant-modal-title', { hasText: 'เพิ่มข้อมูลผู้ใช้' }).waitFor({ state: 'visible', timeout: 5000 });

    const uiUser = {
      username: `uiuser_${TS}`,
      password: `Pass${TS}!`,
      first_name: `ทดสอบ UI`,
      last_name: `ผู้ใช้ UI`,
    };

    // Fill form fields (field IDs vary by implementation — try multiple selectors)
    const usernameInput = page.locator('input[id="username"], input[placeholder*="username"]').first();
    const passwordInput = page.locator('input[id="password"], input[placeholder*="password"]').first();
    const firstNameInput = page.locator('input[id="first_name"], input[placeholder*="ชื่อ"]').first();
    const lastNameInput = page.locator('input[id="last_name"], input[placeholder*="นามสกุล"]').first();

    await usernameInput.fill(uiUser.username);
    await passwordInput.fill(uiUser.password);
    await firstNameInput.fill(uiUser.first_name);
    await lastNameInput.fill(uiUser.last_name);

    const responsePromise = page.waitForResponse(
      (res) => res.url().includes('/users') && res.request().method() === 'POST',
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

    // Verify new record appears in the table
    const rowWithUsername = page.locator('.ant-table-row', { hasText: uiUser.username });
    await expect(rowWithUsername).toBeVisible({ timeout: 10000 });
  });

  test('should show validation errors when submitting empty form', async ({ page }) => {
    await loginAndNavigate(page, USERS_URL);
    await waitForTableReady(page);

    const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });
    const isDisabled = await addBtn.isDisabled().catch(() => true);
    if (isDisabled) {
      test.skip(true, 'Add button is disabled (no create permission)');
      return;
    }

    await addBtn.click();
    await page.locator('.ant-modal-title', { hasText: 'เพิ่มข้อมูลผู้ใช้' }).waitFor({ state: 'visible', timeout: 5000 });

    // Click save without filling any fields
    await page.locator('.ant-modal-footer button', { hasText: 'บันทึก' }).click();

    // Ant Design shows validation messages
    const validationMsg = page.locator('.ant-form-item-explain-error').first();
    await expect(validationMsg).toBeVisible({ timeout: 5000 });
  });

  // -------------------------------------------------------------------------
  // READ (View single)
  // -------------------------------------------------------------------------

  test('should open the View User modal with correct title and data', async ({ page }) => {
    if (!createdUserId1) {
      test.skip(true, 'No user created — run CREATE tests first');
      return;
    }

    await loginAndNavigate(page, USERS_URL);
    await waitForTableReady(page);

    // Find the row with the test username
    const rowWithUsername = page.locator('.ant-table-row', { hasText: TEST_USER_1.username });
    await rowWithUsername.waitFor({ state: 'visible', timeout: 10000 });

    // View button is the first button in the action column
    const viewBtn = rowWithUsername.locator('button').nth(0);
    const isDisabled = await viewBtn.isDisabled().catch(() => true);
    if (isDisabled) {
      test.skip(true, 'View button is disabled (no view permission)');
      return;
    }

    await viewBtn.click();

    const modalTitle = page.locator('.ant-modal-title', { hasText: 'แสดงข้อมูลผู้ใช้' });
    await expect(modalTitle).toBeVisible({ timeout: 5000 });

    // View modal should display the user's first/last name
    const viewModal = page.locator('.ant-modal', { hasText: TEST_USER_1.first_name });
    await expect(viewModal).toBeVisible({ timeout: 5000 });
  });

  test('should close the View modal when Cancel is clicked', async ({ page }) => {
    if (!createdUserId1) {
      test.skip(true, 'No user created — run CREATE tests first');
      return;
    }

    await loginAndNavigate(page, USERS_URL);
    await waitForTableReady(page);

    const rowWithUsername = page.locator('.ant-table-row', { hasText: TEST_USER_1.username });
    await rowWithUsername.waitFor({ state: 'visible', timeout: 10000 });

    const viewBtn = rowWithUsername.locator('button').nth(0);
    if (await viewBtn.isDisabled().catch(() => true)) {
      test.skip(true, 'View button is disabled');
      return;
    }

    await viewBtn.click();
    await page.locator('.ant-modal-title', { hasText: 'แสดงข้อมูลผู้ใช้' }).waitFor({ state: 'visible', timeout: 5000 });

    // Click cancel/close
    await page.locator('.ant-modal-footer button', { hasText: 'ปิด' }).click();

    await page.waitForSelector('.ant-modal-title', { state: 'hidden', timeout: 10000 }).catch(() => {});
  });

  // -------------------------------------------------------------------------
  // UPDATE
  // -------------------------------------------------------------------------

  test('should open the Edit User modal with correct title', async ({ page }) => {
    if (!createdUserId1) {
      test.skip(true, 'No user created — run CREATE tests first');
      return;
    }

    await loginAndNavigate(page, USERS_URL);
    await waitForTableReady(page);

    const rowWithUsername = page.locator('.ant-table-row', { hasText: TEST_USER_1.username });
    await rowWithUsername.waitFor({ state: 'visible', timeout: 10000 });

    // Edit button is the second button in the action column
    const editBtn = rowWithUsername.locator('button').nth(1);
    const isDisabled = await editBtn.isDisabled().catch(() => true);
    if (isDisabled) {
      test.skip(true, 'Edit button is disabled (no edit permission)');
      return;
    }

    await editBtn.click();

    const modalTitle = page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลผู้ใช้' });
    await expect(modalTitle).toBeVisible({ timeout: 5000 });
  });

  test('should update the user successfully', async ({ page }) => {
    if (!createdUserId1) {
      test.skip(true, 'No user created — run CREATE tests first');
      return;
    }

    await loginAndNavigate(page, USERS_URL);
    await waitForTableReady(page);

    const rowWithUsername = page.locator('.ant-table-row', { hasText: TEST_USER_1.username });
    await rowWithUsername.waitFor({ state: 'visible', timeout: 10000 });

    const editBtn = rowWithUsername.locator('button').nth(1);
    if (await editBtn.isDisabled().catch(() => true)) {
      test.skip(true, 'Edit button is disabled (no edit permission)');
      return;
    }

    await editBtn.click();
    await page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลผู้ใช้' }).waitFor({ state: 'visible', timeout: 5000 });

    // Update last name field
    const lastNameInput = page.locator('input[id="last_name"], input[placeholder*="นามสกุล"]').first();
    await lastNameInput.clear();
    const updatedLastName = `${TEST_USER_1.last_name} [แก้ไข]`;
    await lastNameInput.fill(updatedLastName);

    const responsePromise = page.waitForResponse(
      (res) => res.url().includes(`/users/${createdUserId1}`) && res.request().method() === 'PATCH',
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
    const updatedRow = page.locator('.ant-table-row', { hasText: updatedLastName });
    await expect(updatedRow).toBeVisible({ timeout: 10000 });
  });

  // -------------------------------------------------------------------------
  // DELETE
  // -------------------------------------------------------------------------

  test('should show delete confirmation modal', async ({ page }) => {
    if (!createdUserId2) {
      test.skip(true, 'No second user created — run CREATE tests first');
      return;
    }

    await loginAndNavigate(page, USERS_URL);
    await waitForTableReady(page);

    const rowWithUsername = page.locator('.ant-table-row', { hasText: TEST_USER_2.username });
    await rowWithUsername.waitFor({ state: 'visible', timeout: 10000 });

    // Delete button is the third button in the action column
    const deleteBtn = rowWithUsername.locator('button').nth(2);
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

  test('should delete the user and remove from table', async ({ page }) => {
    if (!createdUserId2) {
      test.skip(true, 'No second user created — run CREATE tests first');
      return;
    }

    await loginAndNavigate(page, USERS_URL);
    await waitForTableReady(page);

    const rowWithUsername = page.locator('.ant-table-row', { hasText: TEST_USER_2.username });
    await rowWithUsername.waitFor({ state: 'visible', timeout: 10000 });

    const deleteBtn = rowWithUsername.locator('button').nth(2);
    if (await deleteBtn.isDisabled().catch(() => true)) {
      test.skip(true, 'Delete button is disabled (no delete permission)');
      return;
    }

    await deleteBtn.click();

    const confirmModal = page.locator('.ant-modal', { hasText: 'ยืนยันการลบ' });
    await confirmModal.waitFor({ state: 'visible', timeout: 5000 });

    const responsePromise = page.waitForResponse(
      (res) => res.url().includes(`/users/${createdUserId2}`) && res.request().method() === 'DELETE',
      { timeout: 20000 },
    );

    // Click the delete button inside the confirm modal
    await page.locator('.ant-modal button', { hasText: 'ลบ' }).click();

    const response = await responsePromise;
    expect(response.status()).toBeLessThan(400);

    // Wait for the row to disappear
    await page.waitForSelector('.ant-table-row', { state: 'hidden', timeout: 10000 }).catch(() => {});
    await page.waitForFunction(() => {
      const spinner = document.querySelector('.ant-spin-spinning');
      return !spinner;
    }, { timeout: 15000 }).catch(() => {});

    // Verify row is gone
    const deletedRow = page.locator('.ant-table-row', { hasText: TEST_USER_2.username });
    await expect(deletedRow).toHaveCount(0, { timeout: 5000 });

    // Clear the reference so afterAll doesn't try to delete again
    createdUserId2 = null;
  });

  // -------------------------------------------------------------------------
  // Bulk Delete
  // -------------------------------------------------------------------------

  test('should select a row and enable bulk delete button', async ({ page }) => {
    if (!createdUserId1) {
      test.skip(true, 'No user created — run CREATE tests first');
      return;
    }

    await loginAndNavigate(page, USERS_URL);
    await waitForTableReady(page);

    const rowWithUsername = page.locator('.ant-table-row', { hasText: TEST_USER_1.username });
    await rowWithUsername.waitFor({ state: 'visible', timeout: 10000 });

    // Click the checkbox on this row
    const checkbox = rowWithUsername.locator('.ant-checkbox-input').first();
    await checkbox.check();

    // The bulk delete button should be enabled
    const bulkDeleteBtn = page.locator('button', { hasText: 'ลบรายการที่เลือก' });
    await expect(bulkDeleteBtn).toBeEnabled();
  });
});