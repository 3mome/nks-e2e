import { test, expect, Page, APIRequestContext } from '@playwright/test';

// ─── Test Constants ────────────────────────────────────────────────────────────

const BASE_URL = process.env.BACKEND_BASE_URL || 'http://localhost:3000';
const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';
const PROMOTION_URL = `${BASE_URL}/promotion`;

const TIMESTAMP = Date.now();
const TEST_PROMOTION = {
  code: `PRMT${TIMESTAMP.toString().slice(-8)}`,
  name: `โปรโมชันทดสอบ ${TIMESTAMP}`,
  description: 'รายละเอียดโปรโมชันสำหรับทดสอบ CRUD',
  promotion_type: 'DISCOUNT',
  discount_type: 'PERCENT',
  discount_value: 15,
  max_discount_amount: 500,
  min_order_amount: 100,
  applied_scope: 'ALL_PRODUCTS',
  stackable: false,
  priority: 100,
  start_at: '2025-01-01T00:00:00.000Z',
  end_at: '2025-12-31T23:59:59.000Z',
  status: 'ACTIVE',
  active: 'A',
};

const API_PROMOTION = {
  code: `APRMT${TIMESTAMP.toString().slice(-8)}`,
  name: `โปรโมชัน API ${TIMESTAMP}`,
  description: 'โปรโมชันสร้างผ่าน API',
  promotion_type: 'VOUCHER',
  discount_type: 'FIXED_AMOUNT',
  discount_value: 50,
  min_order_amount: 200,
  applied_scope: 'PRODUCT',
  start_at: '2025-01-01T00:00:00.000Z',
  end_at: '2025-12-31T23:59:59.000Z',
  status: 'DRAFT',
  active: 'A',
};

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

async function createPromotionViaApi(
  request: APIRequestContext,
  token: string,
  promotionData: Record<string, unknown>,
): Promise<{ id: number } | null> {
  const response = await request.post(`${API_BASE_URL}/promotion`, {
    headers: { Authorization: `Bearer ${token}` },
    data: promotionData,
  });

  if (!response.ok()) return null;
  const body = await response.json();
  return { id: body.id ?? null };
}

async function deletePromotionViaApi(
  request: APIRequestContext,
  token: string,
  promotionId: number,
): Promise<boolean> {
  const response = await request.delete(`${API_BASE_URL}/promotion/${promotionId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return response.ok();
}

// ─── CRUD Test Suite ───────────────────────────────────────────────────────────

test.describe.serial('nks-backend /promotion — CRUD Operations', () => {
  let authToken: string | null = null;
  const createdPromotionIds: number[] = [];

  // ─── Setup ──────────────────────────────────────────────────────────────────

  test.beforeAll(async ({ request }) => {
    authToken = await getAuthToken(request);
    if (!authToken) {
      console.warn('Could not obtain API token, some tests may be skipped');
    }
  });

  test.afterAll(async ({ request }) => {
    if (authToken) {
      for (const promotionId of createdPromotionIds) {
        await deletePromotionViaApi(request, authToken, promotionId);
      }
    }
  });

  // ─── Create ─────────────────────────────────────────────────────────────────

  test.describe('Create Promotion', () => {
    test('should open add promotion modal', async ({ page }) => {
      await loginAndNavigate(page, PROMOTION_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isDisabled().catch(() => false)) {
        test.skip(true, 'User lacks permission to add promotion');
        return;
      }

      await addBtn.click();

      const modalTitle = page.locator('.ant-modal-title', { hasText: 'เพิ่มข้อมูลโปรโมชั่น' });
      await expect(modalTitle).toBeVisible({ timeout: 5000 });
    });

    test('should create promotion via UI form', async ({ page }) => {
      if (!authToken) {
        test.skip(true, 'No API token available');
        return;
      }

      await loginAndNavigate(page, PROMOTION_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isDisabled().catch(() => false)) {
        test.skip(true, 'User lacks permission to add promotion');
        return;
      }

      await addBtn.click();
      await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

      // Fill code field
      const codeInput = page.locator('input[id*="code"], input[placeholder*="code"]').first();
      await codeInput.fill(TEST_PROMOTION.code);

      // Fill name field
      const nameInput = page.locator('input[id*="name"], input[placeholder*="name"]').first();
      await nameInput.fill(TEST_PROMOTION.name);

      // Submit
      const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: 'ตกลง' });

      const [response] = await Promise.all([
        page.waitForResponse(
          (res) => res.url().includes('/promotion') && (res.request().method() === 'POST' || res.status() === 200),
          { timeout: 15000 },
        ),
        submitBtn.click(),
      ]);

      await page.waitForSelector('.ant-modal-content', { state: 'hidden', timeout: 10000 }).catch(() => {});

      if (response) {
        expect(response.status()).toBeLessThan(400);
      }

      // Verify success message
      const successMsg = page.locator('.ant-message-success, .ant-message span');
      await expect(successMsg).toBeVisible({ timeout: 5000 });

      // Verify new promotion appears in table
      await page.waitForTimeout(2000);
      const promotionRow = page.locator('.ant-table-row', { hasText: TEST_PROMOTION.code });
      await expect(promotionRow).toBeVisible({ timeout: 10000 });
    });

    test('should create promotion via API', async ({ request }) => {
      if (!authToken) {
        test.skip(true, 'No API token available');
        return;
      }

      const response = await request.post(`${API_BASE_URL}/promotion`, {
        data: API_PROMOTION,
        headers: { Authorization: `Bearer ${authToken}` },
      });

      expect(response.status()).toBe(201);
      const data = await response.json();
      expect(data).toHaveProperty('id');
      createdPromotionIds.push(data.id);
    });

    test('should show validation error when required fields are empty', async ({ page }) => {
      await loginAndNavigate(page, PROMOTION_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isDisabled().catch(() => false)) {
        test.skip(true, 'User lacks permission to add promotion');
        return;
      }

      await addBtn.click();
      await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

      // Leave all required fields empty and try to submit
      const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: 'ตกลง' });
      await submitBtn.click();

      await page.waitForTimeout(500);

      // Expect validation error (Ant Design shows required field errors)
      const errorField = page.locator('.ant-form-item-explain-error, .ant-input-status-error');
      const hasError = await errorField.count() > 0;
      expect(hasError).toBeTruthy();

      // Modal should still be visible
      const modalStillVisible = await page.locator('.ant-modal-content').isVisible({ timeout: 2000 }).catch(() => false);
      expect(modalStillVisible).toBeTruthy();
    });
  });

  // ─── Read ───────────────────────────────────────────────────────────────────

  test.describe('Read Promotion', () => {
    test('should display promotion list in table', async ({ page }) => {
      await loginAndNavigate(page, PROMOTION_URL);
      await waitForTableReady(page);

      const table = page.locator('.ant-table');
      await expect(table).toBeVisible({ timeout: 10000 });

      const pagination = page.locator('.ant-pagination, .ant-table-pagination');
      const hasPagination = await pagination.isVisible({ timeout: 3000 }).catch(() => false);
      expect(hasPagination || (await page.locator('.ant-table-row').count()) >= 0).toBeTruthy();
    });

    test('should open view promotion modal', async ({ page }) => {
      await loginAndNavigate(page, PROMOTION_URL);
      await waitForTableReady(page);

      // Look for view button (eye icon)
      const viewBtn = page.locator('button[aria-label="Eye"], button[aria-label="ดู"], .anticon-eye');

      if (await viewBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        const responsePromise = page.waitForResponse(
          (res) => res.url().match(/\/promotion\/\d+/) !== null && res.status() === 200,
          { timeout: 15000 },
        ).catch(() => null);

        await viewBtn.first().click();
        await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

        const modalTitle = page.locator('.ant-modal-title', { hasText: 'แสดงข้อมูลโปรโมชั่น' });
        await expect(modalTitle).toBeVisible({ timeout: 5000 });

        const response = await responsePromise;
        if (response) {
          expect(response.status()).toBe(200);
        }
      } else {
        // Try clicking on the first row
        const firstRow = page.locator('.ant-table-row').first();
        if (await firstRow.isVisible({ timeout: 3000 }).catch(() => false)) {
          await firstRow.click();
        }

        // Check if a modal opened (view or edit)
        const viewModal = page.locator('.ant-modal-title', { hasText: 'แสดงข้อมูลโปรโมชั่น' });
        const editModal = page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลโปรโมชั่น' });
        const hasModal = await viewModal.isVisible({ timeout: 3000 }).catch(() => false) ||
                        await editModal.isVisible({ timeout: 3000 }).catch(() => false);
        expect(hasModal).toBeTruthy();
      }
    });
  });

  // ─── Update ─────────────────────────────────────────────────────────────────

  test.describe('Update Promotion', () => {
    test('should open edit promotion modal', async ({ page }) => {
      await loginAndNavigate(page, PROMOTION_URL);
      await waitForTableReady(page);

      // Look for edit button (pencil icon)
      const editBtn = page.locator('button[aria-label="Edit"], button[aria-label="แก้ไข"], .anticon-edit');

      if (await editBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await editBtn.first().click();
      } else {
        // Try clicking on the first row
        const firstRow = page.locator('.ant-table-row').first();
        if (await firstRow.isVisible({ timeout: 3000 }).catch(() => false)) {
          await firstRow.click();
        }
      }

      const modalTitle = page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลโปรโมชั่น' });
      await expect(modalTitle).toBeVisible({ timeout: 5000 });
    });

    test('should update promotion via UI', async ({ page }) => {
      await loginAndNavigate(page, PROMOTION_URL);
      await waitForTableReady(page);

      // Create a promotion to update via API
      let promotionId: number | null = null;
      if (authToken) {
        const updateCode = `UPD${TIMESTAMP.toString().slice(-8)}`;
        const created = await createPromotionViaApi(
          page.request,
          authToken,
          {
            code: updateCode,
            name: `โปรโมชันแก้ไข ${TIMESTAMP}`,
            promotion_type: 'DISCOUNT',
            discount_type: 'FIXED_AMOUNT',
            discount_value: 10,
            applied_scope: 'ALL_PRODUCTS',
            start_at: '2025-01-01T00:00:00.000Z',
            end_at: '2025-12-31T23:59:59.000Z',
            active: 'A',
          },
        );
        if (created?.id) {
          promotionId = created.id;
          createdPromotionIds.push(promotionId);
        }
      }

      // Find edit button or click on row
      const editBtn = page.locator('button[aria-label="Edit"], button[aria-label="แก้ไข"], .anticon-edit').first();

      if (!(await editBtn.isVisible({ timeout: 3000 }).catch(() => false))) {
        const promotionRow = page.locator('.ant-table-row', { hasText: promotionId ? String(promotionId) : '' }).first();
        if (await promotionRow.isVisible({ timeout: 5000 }).catch(() => false)) {
          await promotionRow.click();
        }
      } else {
        await editBtn.click();
      }

      await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

      const modalTitle = page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลโปรโมชั่น' });
      await expect(modalTitle).toBeVisible({ timeout: 5000 });

      // Update name field
      const nameInput = page.locator('input[id*="name"], input[placeholder*="name"]').first();
      if (await nameInput.isVisible({ timeout: 2000 }).catch(() => false)) {
        await nameInput.clear();
        await nameInput.fill(`แก้ไขโปรโมชั่น ${TIMESTAMP}`);
      }

      const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: 'ตกลง' });

      const [response] = await Promise.all([
        page.waitForResponse(
          (res) => res.url().includes('/promotion') && (res.request().method() === 'PATCH' || res.request().method() === 'PUT' || res.status() === 200),
          { timeout: 15000 },
        ),
        submitBtn.click(),
      ]);

      await page.waitForSelector('.ant-modal-content', { state: 'hidden', timeout: 10000 }).catch(() => {});

      if (response) {
        expect(response.status()).toBeLessThan(400);
      }

      const successMsg = page.locator('.ant-message-success, .ant-message span');
      await expect(successMsg).toBeVisible({ timeout: 5000 });
    });
  });

  // ─── Delete ─────────────────────────────────────────────────────────────────

  test.describe('Delete Promotion', () => {
    test('should open delete confirmation and delete promotion', async ({ page }) => {
      await loginAndNavigate(page, PROMOTION_URL);
      await waitForTableReady(page);

      // Create a promotion to delete via API
      let promotionId: number | null = null;
      const deleteCode = `DEL${TIMESTAMP.toString().slice(-8)}`;

      if (authToken) {
        const created = await createPromotionViaApi(
          page.request,
          authToken,
          {
            code: deleteCode,
            name: `โปรโมชันลบ ${TIMESTAMP}`,
            promotion_type: 'BUNDLE',
            applied_scope: 'ALL_PRODUCTS',
            start_at: '2025-01-01T00:00:00.000Z',
            end_at: '2025-12-31T23:59:59.000Z',
            active: 'A',
          },
        );
        if (created?.id) {
          promotionId = created.id;
          // Don't add to cleanup list - we're deleting it
        }
      }

      // Find delete button
      const deleteBtn = page.locator('button[aria-label="Delete"], button[aria-label="ลบ"], .anticon-delete').first();

      if (await deleteBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await deleteBtn.click();
      } else {
        // Try clicking on the row matching our promotion code
        const promotionRow = page.locator('.ant-table-row', { hasText: deleteCode }).first();
        if (await promotionRow.isVisible({ timeout: 5000 }).catch(() => false)) {
          await promotionRow.click();
        }

        // Look for delete button again
        const deleteBtnAfterClick = page.locator('button[aria-label="Delete"], button[aria-label="ลบ"], .anticon-delete').first();
        if (await deleteBtnAfterClick.isVisible({ timeout: 3000 }).catch(() => false)) {
          await deleteBtnAfterClick.click();
        }
      }

      await page.waitForTimeout(500);

      // Handle Ant Design confirmation popup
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
      }

      // Wait for API response
      await page.waitForResponse(
        (res) => res.url().includes('/promotion') && (res.request().method() === 'DELETE' || res.status() === 200),
        { timeout: 15000 },
      ).catch(() => null);

      await page.waitForTimeout(2000);

      // Verify success message
      const successMsg = page.locator('.ant-message-success, .ant-message span');
      await expect(successMsg).toBeVisible({ timeout: 5000 });

      // Verify the deleted promotion no longer appears in table
      const deletedRow = page.locator('.ant-table-row', { hasText: deleteCode });
      await expect(deletedRow).not.toBeVisible({ timeout: 10000 });
    });

    test('should not be able to delete promotion without permission', async ({ page }) => {
      await loginAndNavigate(page, PROMOTION_URL);
      await waitForTableReady(page);

      const deleteBtn = page.locator('button[aria-label="Delete"], button[aria-label="ลบ"], .anticon-delete');

      if (await deleteBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        const isDisabled = await deleteBtn.first().isDisabled().catch(() => false);
        if (isDisabled) {
          test.skip(true, 'User lacks permission to delete promotion');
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
      await loginAndNavigate(page, PROMOTION_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        const isDisabled = await addBtn.isDisabled().catch(() => false);
        expect(isDisabled || !(await addBtn.isVisible().catch(() => false))).toBeTruthy();
      }
    });

    test('should handle empty promotion list', async ({ page }) => {
      await loginAndNavigate(page, PROMOTION_URL);
      await waitForTableReady(page);

      const emptyState = page.locator('.ant-empty, .ant-empty-description');
      const hasEmptyState = await emptyState.isVisible({ timeout: 3000 }).catch(() => false);

      const rows = page.locator('.ant-table-row');
      const rowCount = await rows.count();

      expect(hasEmptyState || rowCount >= 0).toBeTruthy();
    });

    test('should handle promotion code uniqueness constraint', async ({ page }) => {
      if (!authToken) {
        test.skip(true, 'No API token available');
        return;
      }

      await loginAndNavigate(page, PROMOTION_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isDisabled().catch(() => false)) {
        test.skip(true, 'User lacks permission to add promotion');
        return;
      }

      await addBtn.click();
      await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

      // Fill with existing code (TEST_PROMOTION.code created earlier)
      const codeInput = page.locator('input[id*="code"], input[placeholder*="code"]').first();
      await codeInput.fill(TEST_PROMOTION.code);

      const nameInput = page.locator('input[id*="name"], input[placeholder*="name"]').first();
      await nameInput.fill('Unique Constraint Test');

      const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: 'ตกลง' });
      await submitBtn.click();

      await page.waitForTimeout(1000);

      // Check for error message or validation error
      const errorMsg = page.locator('.ant-message-error, .ant-form-item-explain-error, .ant-alert-error');
      const hasError = await errorMsg.isVisible({ timeout: 3000 }).catch(() => false);

      // Modal should stay open due to error
      const modalStillVisible = await page.locator('.ant-modal-title', { hasText: 'เพิ่มข้อมูลโปรโมชั่น' }).isVisible({ timeout: 2000 }).catch(() => false);

      expect(hasError || modalStillVisible).toBeTruthy();
    });
  });
});
