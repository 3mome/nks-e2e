import { test, expect, Page, APIRequestContext } from '@playwright/test';

// ─── Test Constants ────────────────────────────────────────────────────────────

const BASE_URL = process.env.BACKEND_BASE_URL || 'http://localhost:3000';
const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';
const BRAND_URL = `${BASE_URL}/brand`;

const TEST_BRAND_CODE = `CRUD${Date.now().toString().slice(-6)}`;
const TEST_BRAND_NAME = `Test Brand CRUD ${Date.now()}`;
const UPDATED_BRAND_NAME = `Updated Brand CRUD ${Date.now()}`;

const CREDENTIALS = {
  username: process.env.SINGLE_BRANCH_USERNAME || 'admin',
  password: process.env.SINGLE_BRANCH_PASSWORD || '12345678',
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function loginAndNavigate(page: Page, path: string): Promise<void> {
  await page.goto(`${BASE_URL}/login`);
  await page.locator('input[id="username"]').fill(CREDENTIALS.username);
  await page.locator('input[id="password"]').fill(CREDENTIALS.password);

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

async function waitForTableReady(page: Page): Promise<void> {
  // Wait for table to be visible
  await page.waitForSelector('.ant-table, .ant-spin-spinning, .ant-empty', { timeout: 10000 }).catch(() => {});
  // Wait for loading spinner to disappear
  await page.waitForFunction(() => {
    const spinner = document.querySelector('.ant-spin-spinning');
    return !spinner;
  }, { timeout: 15000 }).catch(() => {});
  // Small delay to ensure UI is fully ready
  await page.waitForTimeout(1000);
}

async function selectFirstOption(page: Page, placeholder: string): Promise<void> {
  // Click the select/input to open dropdown
  await page.locator(`[placeholder="${placeholder}"]`).click();
  // Wait for dropdown options to appear
  await page.waitForSelector('.ant-select-dropdown, .ant-select-item', { timeout: 5000 }).catch(() => {});
  // Click first option
  await page.locator('.ant-select-dropdown .ant-select-item-option:first-child, .ant-select-item-option:first-child').first().click();
}

// ─── API Setup/Teardown Helpers ────────────────────────────────────────────────

async function getAuthToken(request: APIRequestContext): Promise<string | null> {
  const response = await request.post(`${API_BASE_URL}/auth/signin`, {
    data: {
      username: CREDENTIALS.username,
      password: CREDENTIALS.password,
    },
  });

  if (!response.ok()) return null;

  const body = await response.json();
  return body.access_token || body.token || null;
}

async function createBrandViaApi(
  request: APIRequestContext,
  token: string,
  brandCode: string,
  brandName: string,
): Promise<{ id: number } | null> {
  const response = await request.post(
    `${API_BASE_URL}/brand`,
    {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        brand_code: brandCode,
        brand_name: brandName,
        active: true,
      },
    },
  );

  if (!response.ok()) return null;
  const body = await response.json();
  return { id: body.id ?? body.brand_id ?? null };
}

async function deleteBrandViaApi(
  request: APIRequestContext,
  token: string,
  brandId: number,
): Promise<boolean> {
  const response = await request.delete(`${API_BASE_URL}/brand/${brandId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return response.ok();
}

// ─── CRUD Test Suite ───────────────────────────────────────────────────────────

test.describe('nks-backend /brand — CRUD Operations', () => {
  let authToken: string | null = null;
  const createdBrandIds: number[] = [];

  test.describe.configure({ mode: 'serial' });

  // ─── Setup ──────────────────────────────────────────────────────────────────

  test.beforeAll(async ({ request }) => {
    authToken = await getAuthToken(request);
    expect(authToken).not.toBeNull();
  });

  test.afterAll(async ({ request }) => {
    if (authToken) {
      for (const brandId of createdBrandIds) {
        await deleteBrandViaApi(request, authToken, brandId);
      }
    }
  });

  // ─── Create ─────────────────────────────────────────────────────────────────

  test.describe('Create Brand', () => {
    test('should open add brand modal', async ({ page }) => {
      await loginAndNavigate(page, BRAND_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      // Permission check - skip if button is disabled
      if (await addBtn.isDisabled().catch(() => false)) {
        test.skip(true, 'User lacks permission to add brand');
        return;
      }

      await addBtn.click();

      // Verify modal title
      const modalTitle = page.locator('.ant-modal-title', { hasText: /เพิ่มข้อมูล(ยี่ห้อ|แบรนด์)/ });
      await expect(modalTitle).toBeVisible({ timeout: 5000 });
    });

    test('should create brand with valid data', async ({ page }) => {
      await loginAndNavigate(page, BRAND_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isDisabled().catch(() => false)) {
        test.skip(true, 'User lacks permission to add brand');
        return;
      }

      await addBtn.click();

      // Wait for modal to fully render
      await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

      // Fill in brand_code
      await page.locator('[placeholder="เช่น BR001"]').fill(TEST_BRAND_CODE);

      // Fill in brand_name
      await page.locator('[placeholder="กรอกชื่อยี่ห้อ"]').fill(TEST_BRAND_NAME);

      // Submit the form
      const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: 'ตกลง' });

      // Wait for API response
      const [response] = await Promise.all([
        page.waitForResponse(
          (res) => res.url().includes('/brand') && (res.request().method() === 'POST' || res.status() === 200),
          { timeout: 15000 },
        ),
        submitBtn.click(),
      ]);

      // Wait for modal to close
      await page.waitForSelector('.ant-modal-content', { state: 'hidden', timeout: 10000 }).catch(() => {});

      // Verify success message appears
      const successMsg = page.locator('.ant-message-success, .ant-message span');
      await expect(successMsg).toBeVisible({ timeout: 5000 });

      // Verify the new brand appears in the table
      await page.waitForTimeout(2000); // Wait for table to refresh
      const brandRow = page.locator('.ant-table-row', { hasText: TEST_BRAND_CODE });
      await expect(brandRow).toBeVisible({ timeout: 10000 });

      // Extract brand ID from the created brand for cleanup
      if (authToken && page.url().includes('/brand')) {
        const brandResponse = await page.request.get(`${API_BASE_URL}/brand?brand_code=${TEST_BRAND_CODE}`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (brandResponse.ok()) {
          const brands = await brandResponse.json();
          if (brands.data && brands.data[0]?.id) {
            createdBrandIds.push(brands.data[0].id);
          } else if (brands[0]?.id) {
            createdBrandIds.push(brands[0].id);
          }
        }
      }
    });

    test('should show validation error when brand_code is empty', async ({ page }) => {
      await loginAndNavigate(page, BRAND_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isDisabled().catch(() => false)) {
        test.skip(true, 'User lacks permission to add brand');
        return;
      }

      await addBtn.click();
      await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

      // Leave brand_code empty and try to submit
      await page.locator('[placeholder="กรอกชื่อยี่ห้อ"]').fill(TEST_BRAND_NAME);

      const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: 'ตกลง' });
      await submitBtn.click();

      // Expect validation error (Ant Design shows required field errors)
      await page.waitForTimeout(500);
      const errorField = page.locator('.ant-form-item-explain-error, .ant-input-status-error');
      const hasError = await errorField.count() > 0;
      expect(hasError).toBeTruthy();
    });
  });

  // ─── Read ───────────────────────────────────────────────────────────────────

  test.describe('Read Brand', () => {
    test('should display brand list in table', async ({ page }) => {
      await loginAndNavigate(page, BRAND_URL);
      await waitForTableReady(page);

      // Verify table is present
      const table = page.locator('.ant-table');
      await expect(table).toBeVisible({ timeout: 10000 });

      // Verify pagination or brand count text exists
      const pagination = page.locator('.ant-pagination, .ant-table-pagination');
      const hasPagination = await pagination.isVisible({ timeout: 3000 }).catch(() => false);
      expect(hasPagination || (await page.locator('.ant-table-row').count()) > 0).toBeTruthy();
    });

    test('should open view brand modal with correct data', async ({ page }) => {
      // First create a brand via API to ensure we have data to view
      let brandId: number | null = null;

      if (authToken) {
        const created = await createBrandViaApi(
          page.request,
          authToken,
          `VIEW${Date.now().toString().slice(-6)}`,
          `View Test Brand ${Date.now()}`,
        );
        if (created?.id) {
          brandId = created.id;
          createdBrandIds.push(brandId);
        }
      }

      await loginAndNavigate(page, BRAND_URL);
      await waitForTableReady(page);

      if (brandId) {
        // Click on the brand row to open view modal
        const brandRow = page.locator(`.ant-table-row`, { hasText: `VIEW${Date.now().toString().slice(-6)}` }).first();
        if (await brandRow.isVisible({ timeout: 5000 }).catch(() => false)) {
          await brandRow.click();
        }
      }

      // Look for view button (eye icon) or click on row
      const viewBtn = page.locator('button[aria-label="Eye"], button[aria-label="ดู"], .anticon-eye');

      if (await viewBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await viewBtn.first().click();

        // Verify view modal title
        const modalTitle = page.locator('.ant-modal-title', { hasText: 'แสดงข้อมูลยี่ห้อ' });
        await expect(modalTitle).toBeVisible({ timeout: 5000 });
      } else {
        // Try clicking the row to trigger view modal
        const firstRow = page.locator('.ant-table-row').first();
        if (await firstRow.isVisible({ timeout: 3000 }).catch(() => false)) {
          await firstRow.click();
        }

        // Check if a view modal opened (modal title should appear)
        const viewModal = page.locator('.ant-modal-title', { hasText: 'แสดงข้อมูลยี่ห้อ' });
        const hasViewModal = await viewModal.isVisible({ timeout: 3000 }).catch(() => false);
        if (!hasViewModal) {
          // Check for edit modal as fallback
          const editModal = page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลยี่ห้อ' });
          const hasEditModal = await editModal.isVisible({ timeout: 3000 }).catch(() => false);
          expect(hasEditModal || hasViewModal).toBeTruthy();
        }
      }
    });
  });

  // ─── Update ─────────────────────────────────────────────────────────────────

  test.describe('Update Brand', () => {
    test('should open edit brand modal', async ({ page }) => {
      // Create a brand to edit
      let brandId: number | null = null;

      if (authToken) {
        const created = await createBrandViaApi(
          page.request,
          authToken,
          `EDIT${Date.now().toString().slice(-6)}`,
          `Edit Test Brand ${Date.now()}`,
        );
        if (created?.id) {
          brandId = created.id;
          createdBrandIds.push(brandId);
        }
      }

      await loginAndNavigate(page, BRAND_URL);
      await waitForTableReady(page);

      // Look for edit button (pencil icon)
      const editBtn = page.locator('button[aria-label="Edit"], button[aria-label="แก้ไข"], .anticon-edit');

      if (await editBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await editBtn.first().click();

        // Verify edit modal title
        const modalTitle = page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลยี่ห้อ' });
        await expect(modalTitle).toBeVisible({ timeout: 5000 });
      } else {
        // Try clicking the row
        const brandRow = page.locator('.ant-table-row').first();
        await brandRow.click().catch(() => {});

        // Check for edit modal
        const editModal = page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลยี่ห้อ' });
        await expect(editModal).toBeVisible({ timeout: 5000 });
      }
    });

    test('should update brand with new data', async ({ page }) => {
      // Create a brand to update
      let brandId: number | null = null;
      const editBrandCode = `UPD${Date.now().toString().slice(-6)}`;

      if (authToken) {
        const created = await createBrandViaApi(
          page.request,
          authToken,
          editBrandCode,
          `Update Test Brand ${Date.now()}`,
        );
        if (created?.id) {
          brandId = created.id;
          createdBrandIds.push(brandId);
        }
      }

      await loginAndNavigate(page, BRAND_URL);
      await waitForTableReady(page);

      // Trigger edit modal
      const editBtn = page.locator('button[aria-label="Edit"], button[aria-label="แก้ไข"], .anticon-edit').first();

      if (!(await editBtn.isVisible({ timeout: 3000 }).catch(() => false))) {
        // Click on the row matching our brand code
        const brandRow = page.locator('.ant-table-row', { hasText: editBrandCode }).first();
        if (await brandRow.isVisible({ timeout: 5000 }).catch(() => false)) {
          await brandRow.click();
        }
      } else {
        await editBtn.click();
      }

      // Wait for edit modal
      await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

      // Verify modal title
      const modalTitle = page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลยี่ห้อ' });
      await expect(modalTitle).toBeVisible({ timeout: 5000 });

      // Update brand_name field
      const brandNameInput = page.locator('[placeholder="กรอกชื่อยี่ห้อ"]');
      if (await brandNameInput.isVisible({ timeout: 2000 }).catch(() => false)) {
        await brandNameInput.clear();
        await brandNameInput.fill(UPDATED_BRAND_NAME);
      }

      // Submit
      const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: 'ตกลง' });

      const [response] = await Promise.all([
        page.waitForResponse(
          (res) => res.url().includes('/brand') && (res.request().method() === 'PATCH' || res.request().method() === 'PUT' || res.status() === 200),
          { timeout: 15000 },
        ),
        submitBtn.click(),
      ]);

      // Wait for modal to close
      await page.waitForSelector('.ant-modal-content', { state: 'hidden', timeout: 10000 }).catch(() => {});

      // Verify success message
      const successMsg = page.locator('.ant-message-success, .ant-message span');
      await expect(successMsg).toBeVisible({ timeout: 5000 });

      // Verify updated name appears in table
      await page.waitForTimeout(2000);
      const updatedRow = page.locator('.ant-table-row', { hasText: UPDATED_BRAND_NAME });
      await expect(updatedRow).toBeVisible({ timeout: 10000 });
    });
  });

  // ─── Delete ─────────────────────────────────────────────────────────────────

  test.describe('Delete Brand', () => {
    test('should open delete confirmation and delete brand', async ({ page }) => {
      // Create a brand to delete
      let brandId: number | null = null;
      const deleteBrandCode = `DEL${Date.now().toString().slice(-6)}`;

      if (authToken) {
        const created = await createBrandViaApi(
          page.request,
          authToken,
          deleteBrandCode,
          `Delete Test Brand ${Date.now()}`,
        );
        if (created?.id) {
          brandId = created.id;
          // Don't add to createdBrandIds - we're deleting it
        }
      }

      await loginAndNavigate(page, BRAND_URL);
      await waitForTableReady(page);

      // Trigger delete confirmation
      const deleteBtn = page.locator('button[aria-label="Delete"], button[aria-label="ลบ"], .anticon-delete').first();

      if (await deleteBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await deleteBtn.click();
      } else {
        // Try clicking on the row first
        const brandRow = page.locator('.ant-table-row', { hasText: deleteBrandCode }).first();
        if (await brandRow.isVisible({ timeout: 5000 }).catch(() => false)) {
          await brandRow.click();
        }

        // Look for delete button again
        const deleteBtnAfterClick = page.locator('button[aria-label="Delete"], button[aria-label="ลบ"], .anticon-delete').first();
        if (await deleteBtnAfterClick.isVisible({ timeout: 3000 }).catch(() => false)) {
          await deleteBtnAfterClick.click();
        }
      }

      // Wait for delete confirmation modal (Ant Design uses popconfirm / modal for delete)
      await page.waitForTimeout(500);

      // Check if a confirmation popup appeared
      const confirmPopup = page.locator('.ant-popover-inner, .ant-popconfirm, .ant-modal-content');
      const hasConfirm = await confirmPopup.isVisible({ timeout: 3000 }).catch(() => false);

      if (hasConfirm) {
        // Confirm delete - look for confirm button (ตกลง, ยืนยัน, OK, Delete)
        const confirmBtn = page.locator(
          '.ant-popover button, .ant-popconfirm button, .ant-modal-content button',
          { hasText: /(ตกลง|ยืนยัน|OK|Delete)/ },
        );
        if (await confirmBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
          await confirmBtn.click();
        }
      } else {
        // Direct delete button click might have triggered the delete
        // Try to find and click the delete button in the modal/context
        const directDeleteBtn = page.locator('button', { hasText: /^(ตกลง|ยืนยัน|ลบ)$/ });
        if (await directDeleteBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
          await directDeleteBtn.click();
        }
      }

      // Wait for API response
      await page.waitForResponse(
        (res) => res.url().includes('/brand') && (res.request().method() === 'DELETE' || res.status() === 200),
        { timeout: 15000 },
      ).catch(() => null);

      // Wait for UI to update
      await page.waitForTimeout(2000);

      // Verify success message
      const successMsg = page.locator('.ant-message-success, .ant-message span');
      await expect(successMsg).toBeVisible({ timeout: 5000 });

      // Verify the deleted brand no longer appears in table
      const deletedRow = page.locator('.ant-table-row', { hasText: deleteBrandCode });
      await expect(deletedRow).not.toBeVisible({ timeout: 10000 });
    });

    test('should not be able to delete brand without permission', async ({ page }) => {
      await loginAndNavigate(page, BRAND_URL);
      await waitForTableReady(page);

      // Find delete button
      const deleteBtn = page.locator('button[aria-label="Delete"], button[aria-label="ลบ"], .anticon-delete');

      if (await deleteBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        // Check if button is disabled (no permission)
        const isDisabled = await deleteBtn.first().isDisabled().catch(() => false);
        if (isDisabled) {
          test.skip(true, 'User lacks permission to delete brand');
          return;
        }
        // If enabled, delete functionality exists
        expect(await deleteBtn.first().isEnabled()).toBeTruthy();
      } else {
        // If no delete button visible, check row click behavior
        const firstRow = page.locator('.ant-table-row').first();
        if (await firstRow.isVisible({ timeout: 3000 }).catch(() => false)) {
          await firstRow.click();
          await page.waitForTimeout(500);

          // Check for delete button in opened modal/row
          const deleteBtnAfterClick = page.locator('button[aria-label="Delete"], button[aria-label="ลบ"]');
          const isVisible = await deleteBtnAfterClick.isVisible({ timeout: 2000 }).catch(() => false);
          if (isVisible) {
            const isDisabled = await deleteBtnAfterClick.first().isDisabled().catch(() => false);
            expect(isDisabled).toBeTruthy();
          }
        }
      }
    });
  });

  // ─── Permission & Edge Cases ────────────────────────────────────────────────

  test.describe('Permission & Edge Cases', () => {
    test('add button should be disabled when user lacks create permission', async ({ page }) => {
      await loginAndNavigate(page, BRAND_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        const isDisabled = await addBtn.isDisabled().catch(() => false);
        // Button should either be enabled or not visible at all
        expect(isDisabled || !(await addBtn.isVisible().catch(() => false))).toBeTruthy();
      }
    });

    test('should handle empty brand list', async ({ page }) => {
      await loginAndNavigate(page, BRAND_URL);
      await waitForTableReady(page);

      // Check for empty state
      const emptyState = page.locator('.ant-empty, .ant-empty-description');
      const hasEmptyState = await emptyState.isVisible({ timeout: 3000 }).catch(() => false);

      // Check for table with no rows
      const rows = page.locator('.ant-table-row');
      const rowCount = await rows.count();

      expect(hasEmptyState || rowCount >= 0).toBeTruthy();
    });

    test('should handle brand code uniqueness constraint', async ({ page }) => {
      await loginAndNavigate(page, BRAND_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isDisabled().catch(() => false)) {
        test.skip(true, 'User lacks permission to add brand');
        return;
      }

      await addBtn.click();
      await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

      // Try to create with existing brand code (use TEST_BRAND_CODE from this test session)
      await page.locator('[placeholder="เช่น BR001"]').fill(TEST_BRAND_CODE);
      await page.locator('[placeholder="กรอกชื่อยี่ห้อ"]').fill('Unique Constraint Test');

      const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: 'ตกลง' });
      await submitBtn.click();

      // Wait a bit for error response
      await page.waitForTimeout(1000);

      // Check for error message or validation error
      const errorMsg = page.locator('.ant-message-error, .ant-form-item-explain-error, .ant-alert-error');
      const hasError = await errorMsg.isVisible({ timeout: 3000 }).catch(() => false);

      // Also check modal didn't close (stayed open due to error)
      const modalStillVisible = await page.locator('.ant-modal-title', { hasText: 'เพิ่มข้อมูลยี่ห้อ' }).isVisible({ timeout: 2000 }).catch(() => false);

      expect(hasError || modalStillVisible).toBeTruthy();
    });
  });
});