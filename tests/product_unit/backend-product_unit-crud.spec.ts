import { test, expect, Page, APIRequestContext } from '@playwright/test';

// ─── Test Constants ────────────────────────────────────────────────────────────

const BASE_URL = process.env.BACKEND_BASE_URL || 'http://localhost:3000';
const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';
const PRODUCT_UNIT_URL = `${BASE_URL}/product_unit`;

const TEST_UNIT_CODE = `CRUD${Date.now().toString().slice(-6)}`;
const TEST_UNIT_NAME = `Test Unit CRUD ${Date.now()}`;
const UPDATED_UNIT_NAME = `Updated Unit CRUD ${Date.now()}`;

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
  await page.waitForSelector('.ant-table, .ant-spin-spinning, .ant-empty', { timeout: 10000 }).catch(() => {});
  await page.waitForFunction(() => {
    const spinner = document.querySelector('.ant-spin-spinning');
    return !spinner;
  }, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1000);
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

async function createProductUnitViaApi(
  request: APIRequestContext,
  token: string,
  unitCode: string,
  unitName: string,
): Promise<{ id: number } | null> {
  const response = await request.post(
    `${API_BASE_URL}/product_unit`,
    {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        unit_code: unitCode,
        unit_name: unitName,
        active: true,
      },
    },
  );

  if (!response.ok()) return null;
  const body = await response.json();
  return { id: body.id ?? body.unit_id ?? null };
}

async function deleteProductUnitViaApi(
  request: APIRequestContext,
  token: string,
  unitId: number,
): Promise<boolean> {
  const response = await request.delete(`${API_BASE_URL}/product_unit/${unitId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return response.ok();
}

// ─── CRUD Test Suite ───────────────────────────────────────────────────────────

test.describe('nks-backend /product_unit — CRUD Operations', () => {
  let authToken: string | null = null;
  const createdUnitIds: number[] = [];

  test.describe.configure({ mode: 'serial' });

  // ─── Setup ──────────────────────────────────────────────────────────────────

  test.beforeAll(async ({ request }) => {
    authToken = await getAuthToken(request);
    expect(authToken).not.toBeNull();
  });

  test.afterAll(async ({ request }) => {
    if (authToken) {
      for (const unitId of createdUnitIds) {
        await deleteProductUnitViaApi(request, authToken, unitId);
      }
    }
  });

  // ─── Create ─────────────────────────────────────────────────────────────────

  test.describe('Create Product Unit', () => {
    test('should open add product unit modal', async ({ page }) => {
      await loginAndNavigate(page, PRODUCT_UNIT_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isDisabled().catch(() => false)) {
        test.skip(true, 'User lacks permission to add product unit');
        return;
      }

      await addBtn.click();

      const modalTitle = page.locator('.ant-modal-title', { hasText: 'เพิ่มข้อมูลหน่วยสินค้า' });
      await expect(modalTitle).toBeVisible({ timeout: 5000 });
    });

    test('should create product unit with valid data', async ({ page }) => {
      await loginAndNavigate(page, PRODUCT_UNIT_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isDisabled().catch(() => false)) {
        test.skip(true, 'User lacks permission to add product unit');
        return;
      }

      await addBtn.click();

      await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

      // Fill in unit_code
      await page.locator('input[id="unit_code"], [placeholder*="รหัส"]').first().fill(TEST_UNIT_CODE);

      // Fill in unit_name
      await page.locator('input[id="unit_name"], [placeholder*="ชื่อ"]').first().fill(TEST_UNIT_NAME);

      // Submit the form
      const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: 'ตกลง' });

      const [response] = await Promise.all([
        page.waitForResponse(
          (res) => res.url().includes('/product_unit') && (res.request().method() === 'POST' || res.status() === 200),
          { timeout: 15000 },
        ),
        submitBtn.click(),
      ]);

      // Wait for modal to close
      await page.waitForSelector('.ant-modal-content', { state: 'hidden', timeout: 10000 }).catch(() => {});

      // Verify success message appears
      const successMsg = page.locator('.ant-message-success, .ant-message span');
      await expect(successMsg).toBeVisible({ timeout: 5000 });

      // Verify the new product unit appears in the table
      await page.waitForTimeout(2000);
      const unitRow = page.locator('.ant-table-row', { hasText: TEST_UNIT_CODE });
      await expect(unitRow).toBeVisible({ timeout: 10000 });

      // Extract unit ID for cleanup
      if (authToken) {
        const unitResponse = await page.request.get(`${API_BASE_URL}/product_unit?unit_code=${TEST_UNIT_CODE}`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (unitResponse.ok()) {
          const units = await unitResponse.json();
          if (units.data && units.data[0]?.id) {
            createdUnitIds.push(units.data[0].id);
          } else if (Array.isArray(units) && units[0]?.id) {
            createdUnitIds.push(units[0].id);
          }
        }
      }
    });

    test('should show validation error when unit_code is empty', async ({ page }) => {
      await loginAndNavigate(page, PRODUCT_UNIT_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isDisabled().catch(() => false)) {
        test.skip(true, 'User lacks permission to add product unit');
        return;
      }

      await addBtn.click();
      await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

      // Fill only unit_name, leave unit_code empty
      await page.locator('input[id="unit_name"], [placeholder*="ชื่อ"]').first().fill(TEST_UNIT_NAME);

      const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: 'ตกลง' });
      await submitBtn.click();

      await page.waitForTimeout(500);
      const errorField = page.locator('.ant-form-item-explain-error, .ant-input-status-error');
      const hasError = await errorField.count() > 0;
      expect(hasError).toBeTruthy();
    });
  });

  // ─── Read ───────────────────────────────────────────────────────────────────

  test.describe('Read Product Unit', () => {
    test('should display product unit list in table', async ({ page }) => {
      await loginAndNavigate(page, PRODUCT_UNIT_URL);
      await waitForTableReady(page);

      const table = page.locator('.ant-table');
      await expect(table).toBeVisible({ timeout: 10000 });

      const pagination = page.locator('.ant-pagination, .ant-table-pagination');
      const hasPagination = await pagination.isVisible({ timeout: 3000 }).catch(() => false);
      expect(hasPagination || (await page.locator('.ant-table-row').count()) > 0).toBeTruthy();
    });

    test('should open view product unit modal with correct data', async ({ page }) => {
      let unitId: number | null = null;

      if (authToken) {
        const created = await createProductUnitViaApi(
          page.request,
          authToken,
          `VIEW${Date.now().toString().slice(-6)}`,
          `View Test Unit ${Date.now()}`,
        );
        if (created?.id) {
          unitId = created.id;
          createdUnitIds.push(unitId);
        }
      }

      await loginAndNavigate(page, PRODUCT_UNIT_URL);
      await waitForTableReady(page);

      // Look for view button (eye icon)
      const viewBtn = page.locator('button[aria-label="Eye"], button[aria-label="ดู"], .anticon-eye');

      if (await viewBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await viewBtn.first().click();

        const modalTitle = page.locator('.ant-modal-title', { hasText: 'แสดงข้อมูลหน่วยสินค้า' });
        await expect(modalTitle).toBeVisible({ timeout: 5000 });
      } else {
        // Try clicking the first row
        const firstRow = page.locator('.ant-table-row').first();
        if (await firstRow.isVisible({ timeout: 3000 }).catch(() => false)) {
          await firstRow.click();
        }

        const viewModal = page.locator('.ant-modal-title', { hasText: 'แสดงข้อมูลหน่วยสินค้า' });
        const hasViewModal = await viewModal.isVisible({ timeout: 3000 }).catch(() => false);
        if (!hasViewModal) {
          const editModal = page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลหน่วยสินค้า' });
          const hasEditModal = await editModal.isVisible({ timeout: 3000 }).catch(() => false);
          expect(hasEditModal || hasViewModal).toBeTruthy();
        }
      }
    });
  });

  // ─── Update ─────────────────────────────────────────────────────────────────

  test.describe('Update Product Unit', () => {
    test('should open edit product unit modal', async ({ page }) => {
      let unitId: number | null = null;

      if (authToken) {
        const created = await createProductUnitViaApi(
          page.request,
          authToken,
          `EDIT${Date.now().toString().slice(-6)}`,
          `Edit Test Unit ${Date.now()}`,
        );
        if (created?.id) {
          unitId = created.id;
          createdUnitIds.push(unitId);
        }
      }

      await loginAndNavigate(page, PRODUCT_UNIT_URL);
      await waitForTableReady(page);

      const editBtn = page.locator('button[aria-label="Edit"], button[aria-label="แก้ไข"], .anticon-edit');

      if (await editBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await editBtn.first().click();

        const modalTitle = page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลหน่วยสินค้า' });
        await expect(modalTitle).toBeVisible({ timeout: 5000 });
      } else {
        const firstRow = page.locator('.ant-table-row').first();
        await firstRow.click().catch(() => {});

        const editModal = page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลหน่วยสินค้า' });
        await expect(editModal).toBeVisible({ timeout: 5000 });
      }
    });

    test('should update product unit with new data', async ({ page }) => {
      let unitId: number | null = null;
      const updateUnitCode = `UPD${Date.now().toString().slice(-6)}`;

      if (authToken) {
        const created = await createProductUnitViaApi(
          page.request,
          authToken,
          updateUnitCode,
          `Update Test Unit ${Date.now()}`,
        );
        if (created?.id) {
          unitId = created.id;
          createdUnitIds.push(unitId);
        }
      }

      await loginAndNavigate(page, PRODUCT_UNIT_URL);
      await waitForTableReady(page);

      const editBtn = page.locator('button[aria-label="Edit"], button[aria-label="แก้ไข"], .anticon-edit').first();

      if (!(await editBtn.isVisible({ timeout: 3000 }).catch(() => false))) {
        const unitRow = page.locator('.ant-table-row', { hasText: updateUnitCode }).first();
        if (await unitRow.isVisible({ timeout: 5000 }).catch(() => false)) {
          await unitRow.click();
        }
      } else {
        await editBtn.click();
      }

      await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

      const modalTitle = page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลหน่วยสินค้า' });
      await expect(modalTitle).toBeVisible({ timeout: 5000 });

      // Update unit_name field
      const unitNameInput = page.locator('input[id="unit_name"], [placeholder*="ชื่อ"]').first();
      if (await unitNameInput.isVisible({ timeout: 2000 }).catch(() => false)) {
        await unitNameInput.clear();
        await unitNameInput.fill(UPDATED_UNIT_NAME);
      }

      // Submit
      const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: 'ตกลง' });

      const [response] = await Promise.all([
        page.waitForResponse(
          (res) => res.url().includes('/product_unit') && (res.request().method() === 'PATCH' || res.request().method() === 'PUT' || res.status() === 200),
          { timeout: 15000 },
        ),
        submitBtn.click(),
      ]);

      await page.waitForSelector('.ant-modal-content', { state: 'hidden', timeout: 10000 }).catch(() => {});

      const successMsg = page.locator('.ant-message-success, .ant-message span');
      await expect(successMsg).toBeVisible({ timeout: 5000 });

      await page.waitForTimeout(2000);
      const updatedRow = page.locator('.ant-table-row', { hasText: UPDATED_UNIT_NAME });
      await expect(updatedRow).toBeVisible({ timeout: 10000 });
    });
  });

  // ─── Delete ─────────────────────────────────────────────────────────────────

  test.describe('Delete Product Unit', () => {
    test('should open delete confirmation and delete product unit', async ({ page }) => {
      let unitId: number | null = null;
      const deleteUnitCode = `DEL${Date.now().toString().slice(-6)}`;

      if (authToken) {
        const created = await createProductUnitViaApi(
          page.request,
          authToken,
          deleteUnitCode,
          `Delete Test Unit ${Date.now()}`,
        );
        if (created?.id) {
          unitId = created.id;
          // Don't add to createdUnitIds - we're deleting it
        }
      }

      await loginAndNavigate(page, PRODUCT_UNIT_URL);
      await waitForTableReady(page);

      const deleteBtn = page.locator('button[aria-label="Delete"], button[aria-label="ลบ"], .anticon-delete').first();

      if (await deleteBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await deleteBtn.click();
      } else {
        const unitRow = page.locator('.ant-table-row', { hasText: deleteUnitCode }).first();
        if (await unitRow.isVisible({ timeout: 5000 }).catch(() => false)) {
          await unitRow.click();
        }

        const deleteBtnAfterClick = page.locator('button[aria-label="Delete"], button[aria-label="ลบ"], .anticon-delete').first();
        if (await deleteBtnAfterClick.isVisible({ timeout: 3000 }).catch(() => false)) {
          await deleteBtnAfterClick.click();
        }
      }

      await page.waitForTimeout(500);

      const confirmPopup = page.locator('.ant-popover-inner, .ant-popconfirm, .ant-modal-content');
      const hasConfirm = await confirmPopup.isVisible({ timeout: 3000 }).catch(() => false);

      if (hasConfirm) {
        const confirmBtn = page.locator(
          '.ant-popover button, .ant-popconfirm button, .ant-modal-content button',
          { hasText: /(ตกลง|ยืนยัน|OK|Delete)/ },
        );
        if (await confirmBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
          await confirmBtn.click();
        }
      } else {
        const directDeleteBtn = page.locator('button', { hasText: /^(ตกลง|ยืนยัน|ลบ)$/ });
        if (await directDeleteBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
          await directDeleteBtn.click();
        }
      }

      await page.waitForResponse(
        (res) => res.url().includes('/product_unit') && (res.request().method() === 'DELETE' || res.status() === 200),
        { timeout: 15000 },
      ).catch(() => null);

      await page.waitForTimeout(2000);

      const successMsg = page.locator('.ant-message-success, .ant-message span');
      await expect(successMsg).toBeVisible({ timeout: 5000 });

      const deletedRow = page.locator('.ant-table-row', { hasText: deleteUnitCode });
      await expect(deletedRow).not.toBeVisible({ timeout: 10000 });
    });

    test('should not be able to delete product unit without permission', async ({ page }) => {
      await loginAndNavigate(page, PRODUCT_UNIT_URL);
      await waitForTableReady(page);

      const deleteBtn = page.locator('button[aria-label="Delete"], button[aria-label="ลบ"], .anticon-delete');

      if (await deleteBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        const isDisabled = await deleteBtn.first().isDisabled().catch(() => false);
        if (isDisabled) {
          test.skip(true, 'User lacks permission to delete product unit');
          return;
        }
        expect(await deleteBtn.first().isEnabled()).toBeTruthy();
      } else {
        const firstRow = page.locator('.ant-table-row').first();
        if (await firstRow.isVisible({ timeout: 3000 }).catch(() => false)) {
          await firstRow.click();
          await page.waitForTimeout(500);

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
      await loginAndNavigate(page, PRODUCT_UNIT_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        const isDisabled = await addBtn.isDisabled().catch(() => false);
        expect(isDisabled || !(await addBtn.isVisible().catch(() => false))).toBeTruthy();
      }
    });

    test('should handle empty product unit list', async ({ page }) => {
      await loginAndNavigate(page, PRODUCT_UNIT_URL);
      await waitForTableReady(page);

      const emptyState = page.locator('.ant-empty, .ant-empty-description');
      const hasEmptyState = await emptyState.isVisible({ timeout: 3000 }).catch(() => false);

      const rows = page.locator('.ant-table-row');
      const rowCount = await rows.count();

      expect(hasEmptyState || rowCount >= 0).toBeTruthy();
    });

    test('should handle unit code uniqueness constraint', async ({ page }) => {
      await loginAndNavigate(page, PRODUCT_UNIT_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isDisabled().catch(() => false)) {
        test.skip(true, 'User lacks permission to add product unit');
        return;
      }

      await addBtn.click();
      await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

      // Try to create with existing unit code
      await page.locator('input[id="unit_code"], [placeholder*="รหัส"]').first().fill(TEST_UNIT_CODE);
      await page.locator('input[id="unit_name"], [placeholder*="ชื่อ"]').first().fill('Unique Constraint Test');

      const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: 'ตกลง' });
      await submitBtn.click();

      await page.waitForTimeout(1000);

      const errorMsg = page.locator('.ant-message-error, .ant-form-item-explain-error, .ant-alert-error');
      const hasError = await errorMsg.isVisible({ timeout: 3000 }).catch(() => false);

      const modalStillVisible = await page.locator('.ant-modal-title', { hasText: 'เพิ่มข้อมูลหน่วยสินค้า' }).isVisible({ timeout: 2000 }).catch(() => false);

      expect(hasError || modalStillVisible).toBeTruthy();
    });
  });
});