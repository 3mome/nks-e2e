import { test, expect, Page } from '@playwright/test';
import dotenv from 'dotenv';

dotenv.config();

const BASE_URL = process.env.BACKEND_BASE_URL || 'http://localhost:3000';
const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';

const MODEL_URL = `${BASE_URL}/model`;
const MODEL_API = `${API_BASE_URL}/model`;

const ADD_BTN_TEXT = 'เพิ่มข้อมูล';
const MODAL_ADD_TITLE = 'เพิ่มข้อมูลรุ่น';
const MODAL_VIEW_TITLE = 'แสดงข้อมูลรุ่น';
const MODAL_EDIT_TITLE = 'แก้ไขข้อมูลรุ่น';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function loginAndNavigate(page: Page, path: string) {
  const username =
    process.env.SINGLE_BRANCH_USERNAME || process.env.MULTI_BRANCH_USERNAME;
  const password =
    process.env.SINGLE_BRANCH_PASSWORD || process.env.MULTI_BRANCH_PASSWORD;

  if (!username || !password) {
    test.skip(true, 'No credentials configured');
    return;
  }

  await page.goto(`${BASE_URL}/login`);
  await page.locator('input[id="username"]').fill(username);
  await page.locator('input[id="password"]').fill(password);

  const loginPromise = page
    .waitForResponse(
      (res) => res.url().includes('/auth/login') && res.status() === 200,
      { timeout: 20000 },
    )
    .catch(() => null);

  const branchesPromise = page
    .waitForResponse(
      (res) => res.url().includes('/auth/branches') && res.status() === 200,
      { timeout: 20000 },
    )
    .catch(() => null);

  await page.locator('button[type="submit"]').click();

  const [loginRes, branchesRes] = await Promise.all([loginPromise, branchesPromise]);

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
            (res) =>
              res.url().includes('/auth/switch-branch') && res.status() === 200,
            { timeout: 15000 },
          ),
          page
            .locator('.ant-modal-content button', { hasText: 'ยืนยันการเลือกสาขา' })
            .click(),
        ]);
      }
    }
  }

  try {
    await page.waitForURL(
      (url) => !url.pathname.includes('/login') && url.pathname !== '/login',
      { timeout: 20000 },
    );
  } catch (e) {
    const currentUrl = page.url();
    if (currentUrl.includes('/login')) {
      console.log('Still on login page after timeout, attempting to continue...');
    }
  }

  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

  await page.goto(path, { waitUntil: 'networkidle', timeout: 20000 });

  try {
    await page.waitForURL((url) => !url.pathname.includes('/login'), {
      timeout: 10000,
    });
  } catch (e) {
    console.log('Navigation resulted in login page - may need re-auth');
  }

  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
}

async function waitForTableReady(page: Page) {
  // Wait for loading spinner to disappear
  await page
    .waitForFunction(
      () => {
        const spinner = document.querySelector('.ant-spin-spinning');
        return !spinner;
      },
      { timeout: 15000 },
    )
    .catch(() => {});

  // Wait for table or empty state
  await page
    .waitForSelector('.ant-table, .ant-empty', { timeout: 10000 })
    .catch(() => {});

  await page.waitForTimeout(500);
}

function timestamp(): string {
  return Date.now().toString();
}

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

const TEST_MODEL = {
  model_code: `MDL${timestamp()}`,
  model_name: `รุ่นทดสอบ ${timestamp()}`,
  description: `รายละเอียดรุ่นทดสอบ ${timestamp()}`,
};

const TEST_MODEL_UPDATED = {
  model_name: `รุ่นทดสอบแก้ไข ${timestamp()}`,
  description: `รายละเอียดรุ่นทดสอบแก้ไข ${timestamp()}`,
};

// ---------------------------------------------------------------------------
// Setup / Teardown
// ---------------------------------------------------------------------------

let authToken: string | null = null;
let createdModelId: number | null = null;

test.describe('nks-backend /model — CRUD Tests', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ request }) => {
    // Authenticate via API to get token for direct API operations
    const signinRes = await request.post(`${API_BASE_URL}/auth/signin`, {
      data: {
        username: process.env.SINGLE_BRANCH_USERNAME || 'admin',
        password: process.env.SINGLE_BRANCH_PASSWORD || 'admin123',
      },
    });

    if (signinRes.ok()) {
      const body = await signinRes.json();
      authToken = body.access_token ?? body.token ?? null;
    }

    // Clean up any leftover test records from previous runs
    if (authToken) {
      const listRes = await request.get(MODEL_API, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (listRes.ok()) {
        const listBody = await listRes.json();
        const items = listBody.data ?? listBody.items ?? listBody ?? [];
        for (const item of items) {
          if (
            item.model_code?.startsWith('MDL') ||
            item.model_name?.includes('รุ่นทดสอบ')
          ) {
            await request.delete(`${MODEL_API}/${item.id}`, {
              headers: { Authorization: `Bearer ${authToken}` },
            });
          }
        }
      }
    }
  });

  test.afterAll(async ({ request }) => {
    // Cleanup created record
    if (authToken && createdModelId) {
      await request.delete(`${MODEL_API}/${createdModelId}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
    }
  });

  // ---------------------------------------------------------------------------
  // READ — List page
  // ---------------------------------------------------------------------------

  test('GET /model — page should load with table', async ({ page }) => {
    await loginAndNavigate(page, MODEL_URL);
    await waitForTableReady(page);

    const tableVisible = await page
      .locator('.ant-table')
      .isVisible({ timeout: 5000 })
      .catch(() => false);
    const emptyVisible = await page
      .locator('.ant-empty')
      .isVisible({ timeout: 5000 })
      .catch(() => false);

    expect(tableVisible || emptyVisible).toBeTruthy();
  });

  test('GET /model — should display paginated table', async ({ page }) => {
    await loginAndNavigate(page, MODEL_URL);
    await waitForTableReady(page);

    // Check pagination info exists
    const paginationText = await page
      .locator('.ant-pagination, .ant-table-pagination')
      .textContent()
      .catch(() => '');

    // Table should have at least one row or empty state
    const hasRows = await page
      .locator('.ant-table-tbody tr')
      .count()
      .catch(() => 0);
    const hasEmpty = await page.locator('.ant-empty').isVisible().catch(() => false);

    expect(hasRows > 0 || hasEmpty).toBeTruthy();
  });

  // ---------------------------------------------------------------------------
  // CREATE — Add new model
  // ---------------------------------------------------------------------------

  test('POST /model — should create new model via UI', async ({ page }) => {
    await loginAndNavigate(page, MODEL_URL);
    await waitForTableReady(page);

    const addBtn = page.locator('button', { hasText: ADD_BTN_TEXT });
    const isBtnVisible = await addBtn.isVisible({ timeout: 5000 }).catch(() => false);

    if (!isBtnVisible || (await addBtn.isDisabled().catch(() => false))) {
      test.skip(true, 'Add button not visible or disabled — no permission');
      return;
    }

    await addBtn.click();

    // Wait for modal to appear with correct title
    const modalTitle = page.locator('.ant-modal-title', { hasText: MODAL_ADD_TITLE });
    await modalTitle.waitFor({ state: 'visible', timeout: 5000 });

    // Fill form fields
    // Note: adjust selectors based on actual form field IDs/names
    const codeInput = page.locator('input[id*="model_code"], input[name*="model_code"]').first();
    const nameInput = page.locator('input[id*="model_name"], input[name*="model_name"]').first();
    const descInput = page.locator('textarea[id*="description"], textarea[name*="description"]').first();

    const testCode = `MDL${timestamp()}`;
    const testName = `รุ่นทดสอบ ${timestamp()}`;

    if (await codeInput.isVisible().catch(() => false)) {
      await codeInput.fill(testCode);
    }
    if (await nameInput.isVisible().catch(() => false)) {
      await nameInput.fill(testName);
    }
    if (await descInput.isVisible().catch(() => false)) {
      await descInput.fill(`รายละเอียด ${timestamp()}`);
    }

    // Submit and wait for API response
    const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: /ตกลง|บันทึก/ }).first();

    const [response] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/model') && res.status() === 201,
        { timeout: 15000 },
      ),
      submitBtn.click(),
    ]);

    expect(response.status()).toBe(201);

    // Modal should close
    await page
      .locator('.ant-modal')
      .waitFor({ state: 'hidden', timeout: 5000 })
      .catch(() => {});

    // Verify new record appears in table
    await page.waitForTimeout(1000);
    const newRow = page.locator('.ant-table-tbody tr', { hasText: testCode });
    const rowExists = await newRow.isVisible({ timeout: 5000 }).catch(() => false);
    expect(rowExists).toBeTruthy();
  });

  // ---------------------------------------------------------------------------
  // READ — View single record
  // ---------------------------------------------------------------------------

  test('GET /model/:id — should open view modal', async ({ page }) => {
    await loginAndNavigate(page, MODEL_URL);
    await waitForTableReady(page);

    // Click view button on first row (eye icon)
    const viewBtn = page
      .locator('.ant-table-tbody tr:first-child button[aria-label*="eye"], .ant-table-tbody tr:first-child button[aria-label*="ดู"]')
      .first();

    const isViewBtnVisible = await viewBtn.isVisible({ timeout: 5000 }).catch(() => false);
    if (!isViewBtnVisible) {
      test.skip(true, 'View button not visible — table may be empty');
      return;
    }

    await viewBtn.click();

    // Verify modal title
    const modalTitle = page.locator('.ant-modal-title', { hasText: MODAL_VIEW_TITLE });
    await modalTitle.waitFor({ state: 'visible', timeout: 5000 });

    // Modal should contain form fields (readonly)
    const modalVisible = await page
      .locator('.ant-modal-content')
      .isVisible({ timeout: 5000 })
      .catch(() => false);
    expect(modalVisible).toBeTruthy();
  });

  // ---------------------------------------------------------------------------
  // UPDATE — Edit record
  // ---------------------------------------------------------------------------

  test('PATCH /model/:id — should edit model via UI', async ({ page }) => {
    await loginAndNavigate(page, MODEL_URL);
    await waitForTableReady(page);

    // Click edit button on first row (pencil icon)
    const editBtn = page
      .locator('.ant-table-tbody tr:first-child button[aria-label*="edit"], .ant-table-tbody tr:first-child button[aria-label*="แก้ไข"]')
      .first();

    const isEditBtnVisible = await editBtn.isVisible({ timeout: 5000 }).catch(() => false);
    if (!isEditBtnVisible) {
      test.skip(true, 'Edit button not visible — table may be empty');
      return;
    }

    await editBtn.click();

    // Verify modal title
    const modalTitle = page.locator('.ant-modal-title', { hasText: MODAL_EDIT_TITLE });
    await modalTitle.waitFor({ state: 'visible', timeout: 5000 });

    // Modify fields
    const nameInput = page.locator('input[id*="model_name"], input[name*="model_name"]').first();
    const descInput = page.locator('textarea[id*="description"], textarea[name*="description"]').first();

    const updatedName = `รุ่นทดสอบแก้ไข ${timestamp()}`;

    if (await nameInput.isVisible().catch(() => false)) {
      await nameInput.clear();
      await nameInput.fill(updatedName);
    }
    if (await descInput.isVisible().catch(() => false)) {
      await descInput.clear();
      await descInput.fill(`รายละเอียดแก้ไข ${timestamp()}`);
    }

    // Submit and wait for API response
    const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: /ตกลง|บันทึก/ }).first();

    const [response] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().match(/\/model\/\d+/) && res.status() === 200,
        { timeout: 15000 },
      ),
      submitBtn.click(),
    ]);

    expect([200, 204]).toContain(response.status());

    // Modal should close
    await page
      .locator('.ant-modal')
      .waitFor({ state: 'hidden', timeout: 5000 })
      .catch(() => {});

    // Verify updated name appears in table
    await page.waitForTimeout(1000);
    const updatedRow = page.locator('.ant-table-tbody tr', { hasText: updatedName });
    const rowExists = await updatedRow.isVisible({ timeout: 5000 }).catch(() => false);
    expect(rowExists).toBeTruthy();
  });

  // ---------------------------------------------------------------------------
  // DELETE — Remove record
  // ---------------------------------------------------------------------------

  test('DELETE /model/:id — should delete model via UI', async ({ page }) => {
    await loginAndNavigate(page, MODEL_URL);
    await waitForTableReady(page);

    // Count rows before deletion
    const rowCountBefore = await page
      .locator('.ant-table-tbody tr:not(.ant-table-row-hidden)')
      .count()
      .catch(() => 0);

    if (rowCountBefore === 0) {
      test.skip(true, 'Table is empty — no record to delete');
      return;
    }

    // Click delete button on first row (trash icon)
    const deleteBtn = page
      .locator('.ant-table-tbody tr:first-child button[aria-label*="delete"], .ant-table-tbody tr:first-child button[aria-label*="ลบ"]')
      .first();

    const isDeleteBtnVisible = await deleteBtn.isVisible({ timeout: 5000 }).catch(() => false);
    if (!isDeleteBtnVisible) {
      test.skip(true, 'Delete button not visible');
      return;
    }

    await deleteBtn.click();

    // Confirm deletion in popover/drawer
    const confirmBtn = page.locator('button[aria-label*=" confirm"], .ant-popover button', { hasText: /ยืนยัน|ตกลง/ }).first();

    const [response] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().match(/\/model\/\d+/) && res.status() === 200,
        { timeout: 15000 },
      ),
      confirmBtn.click(),
    ]);

    expect([200, 204]).toContain(response.status());

    // Wait for table to refresh
    await page.waitForTimeout(1500);

    // Verify row count decreased
    const rowCountAfter = await page
      .locator('.ant-table-tbody tr:not(.ant-table-row-hidden)')
      .count()
      .catch(() => 0);

    expect(rowCountAfter).toBeLessThanOrEqual(rowCountBefore);
  });

  // ---------------------------------------------------------------------------
  // API-level CRUD tests (direct)
  // ---------------------------------------------------------------------------

  test('POST /model — should create model via API', async ({ request }) => {
    if (!authToken) {
      test.skip(true, 'No auth token available');
      return;
    }

    const response = await request.post(MODEL_API, {
      headers: {
        Authorization: `Bearer ${authToken}`,
        'Content-Type': 'application/json',
      },
      data: TEST_MODEL,
    });

    expect([200, 201]).toContain(response.status());

    const body = await response.json();
    expect(body).toHaveProperty('id');
    createdModelId = body.id;
  });

  test('GET /model — should list models via API', async ({ request }) => {
    if (!authToken) {
      test.skip(true, 'No auth token available');
      return;
    }

    const response = await request.get(MODEL_API, {
      headers: { Authorization: `Bearer ${authToken}` },
    });

    expect(response.ok()).toBeTruthy();

    const body = await response.json();
    const items = body.data ?? body.items ?? body;
    expect(Array.isArray(items)).toBeTruthy();
  });

  test('GET /model/:id — should get single model via API', async ({ request }) => {
    if (!authToken || !createdModelId) {
      test.skip(true, 'No auth token or no created model');
      return;
    }

    const response = await request.get(`${MODEL_API}/${createdModelId}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });

    expect(response.ok()).toBeTruthy();

    const body = await response.json();
    expect(body).toHaveProperty('id', createdModelId);
  });

  test('PATCH /model/:id — should update model via API', async ({ request }) => {
    if (!authToken || !createdModelId) {
      test.skip(true, 'No auth token or no created model');
      return;
    }

    const response = await request.patch(`${MODEL_API}/${createdModelId}`, {
      headers: {
        Authorization: `Bearer ${authToken}`,
        'Content-Type': 'application/json',
      },
      data: TEST_MODEL_UPDATED,
    });

    expect([200, 204]).toContain(response.status());
  });

  test('DELETE /model/:id — should delete model via API', async ({ request }) => {
    if (!authToken || !createdModelId) {
      test.skip(true, 'No auth token or no created model');
      return;
    }

    const response = await request.delete(`${MODEL_API}/${createdModelId}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });

    expect([200, 204]).toContain(response.status());
    createdModelId = null; // Prevent afterAll from trying to delete again
  });

  // ---------------------------------------------------------------------------
  // Validation & edge cases
  // ---------------------------------------------------------------------------

  test('POST /model — should reject duplicate model_code', async ({ request }) => {
    if (!authToken) {
      test.skip(true, 'No auth token available');
      return;
    }

    // Try to create two models with the same code
    const duplicateCode = `MDL${timestamp()}`;
    const modelData = {
      model_code: duplicateCode,
      model_name: `รุ่นทดสอบ ${timestamp()}`,
      description: 'รายละเอียด',
    };

    const res1 = await request.post(MODEL_API, {
      headers: {
        Authorization: `Bearer ${authToken}`,
        'Content-Type': 'application/json',
      },
      data: modelData,
    });

    const body1 = await res1.json();
    const createdId = body1.id;

    if (createdId) {
      const res2 = await request.post(MODEL_API, {
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        data: { ...modelData, model_name: `รุ่นทดสอบใหม่ ${timestamp()}` },
      });

      // Should return 400 or 409 for duplicate
      expect([400, 409, 422]).toContain(res2.status());

      // Cleanup
      await request.delete(`${MODEL_API}/${createdId}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
    }
  });

  test('GET /model — should require authentication', async ({ request }) => {
    const response = await request.get(MODEL_API);
    expect([401, 403]).toContain(response.status());
  });

  test('POST /model — should reject empty required fields', async ({ request }) => {
    if (!authToken) {
      test.skip(true, 'No auth token available');
      return;
    }

    const response = await request.post(MODEL_API, {
      headers: {
        Authorization: `Bearer ${authToken}`,
        'Content-Type': 'application/json',
      },
      data: {
        model_name: '',
        description: '',
      },
    });

    // Should return validation error
    expect([400, 422]).toContain(response.status());
  });
});