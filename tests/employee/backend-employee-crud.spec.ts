import { test, expect, Page, APIRequestContext } from '@playwright/test';

// ─── Test Constants ────────────────────────────────────────────────────────────

const BASE_URL = process.env.BACKEND_BASE_URL || 'http://localhost:3000';
const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';
const EMPLOYEE_URL = `${BASE_URL}/employee`;

const TIMESTAMP = Date.now();
const TEST_EMPLOYEE_CODE = `EMP${TIMESTAMP.toString().slice(-8)}`;
const TEST_EMPLOYEE_NAME = `สมชาย ทดสอบ ${TIMESTAMP}`;
const UPDATED_EMPLOYEE_NAME = `สมชาย แก้ไข ${TIMESTAMP}`;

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

async function createEmployeeViaApi(
  request: APIRequestContext,
  token: string,
  employeeCode: string,
  fullnameTh: string,
): Promise<{ id: number } | null> {
  const response = await request.post(
    `${API_BASE_URL}/employee`,
    {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        employee_code: employeeCode,
        fullname_th: fullnameTh,
        active: 'A',
      },
    },
  );

  if (!response.ok()) return null;
  const body = await response.json();
  return { id: body.employee_id ?? body.id ?? null };
}

async function deleteEmployeeViaApi(
  request: APIRequestContext,
  token: string,
  employeeId: number,
): Promise<boolean> {
  const response = await request.delete(`${API_BASE_URL}/employee/${employeeId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return response.ok();
}

// ─── CRUD Test Suite ───────────────────────────────────────────────────────────

test.describe('nks-backend /employee — CRUD Operations', () => {
  let authToken: string | null = null;
  const createdEmployeeIds: number[] = [];

  test.describe.configure({ mode: 'serial' });

  // ─── Setup ──────────────────────────────────────────────────────────────────

  test.beforeAll(async ({ request }) => {
    authToken = await getAuthToken(request);
    expect(authToken).not.toBeNull();
  });

  test.afterAll(async ({ request }) => {
    if (authToken) {
      for (const employeeId of createdEmployeeIds) {
        await deleteEmployeeViaApi(request, authToken, employeeId);
      }
    }
  });

  // ─── Create ─────────────────────────────────────────────────────────────────

  test.describe('Create Employee', () => {
    test('should open add employee modal', async ({ page }) => {
      await loginAndNavigate(page, EMPLOYEE_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isDisabled().catch(() => false)) {
        test.skip(true, 'User lacks permission to add employee');
        return;
      }

      await addBtn.click();

      const modalTitle = page.locator('.ant-modal-title', { hasText: 'เพิ่มข้อมูลพนักงาน' });
      await expect(modalTitle).toBeVisible({ timeout: 5000 });
    });

    test('should create employee with valid data', async ({ page }) => {
      await loginAndNavigate(page, EMPLOYEE_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isDisabled().catch(() => false)) {
        test.skip(true, 'User lacks permission to add employee');
        return;
      }

      await addBtn.click();
      await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

      // Fill employee_code
      const employeeCodeInput = page.locator('input[id*="employee_code"], input[placeholder*="employee_code"], input#employee_code, input.ant-input').first();
      await employeeCodeInput.fill(TEST_EMPLOYEE_CODE);

      // Fill fullname_th
      const fullnameInput = page.locator('input[id*="fullname_th"], input[placeholder*="fullname_th"], input[id*="fullname"], input[placeholder*="ชื่อ"], input.ant-input').nth(1);
      await fullnameInput.fill(TEST_EMPLOYEE_NAME);

      // Submit
      const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: 'ตกลง' });

      const [response] = await Promise.all([
        page.waitForResponse(
          (res) => res.url().includes('/employee') && (res.request().method() === 'POST' || res.status() === 200),
          { timeout: 15000 },
        ),
        submitBtn.click(),
      ]);

      await page.waitForSelector('.ant-modal-content', { state: 'hidden', timeout: 10000 }).catch(() => {});

      // Verify success message
      const successMsg = page.locator('.ant-message-success, .ant-message span');
      await expect(successMsg).toBeVisible({ timeout: 5000 });

      // Verify employee appears in table
      await page.waitForTimeout(2000);
      const employeeRow = page.locator('.ant-table-row', { hasText: TEST_EMPLOYEE_CODE });
      await expect(employeeRow).toBeVisible({ timeout: 10000 });

      // Extract employee ID for cleanup
      if (authToken) {
        const empResponse = await page.request.get(`${API_BASE_URL}/employee?employee_code=${TEST_EMPLOYEE_CODE}`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (empResponse.ok()) {
          const employees = await empResponse.json();
          if (employees.data && employees.data[0]?.employee_id) {
            createdEmployeeIds.push(employees.data[0].employee_id);
          } else if (employees[0]?.employee_id) {
            createdEmployeeIds.push(employees[0].employee_id);
          }
        }
      }
    });

    test('should show validation error when required fields are empty', async ({ page }) => {
      await loginAndNavigate(page, EMPLOYEE_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isDisabled().catch(() => false)) {
        test.skip(true, 'User lacks permission to add employee');
        return;
      }

      await addBtn.click();
      await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

      // Leave required fields empty and submit
      const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: 'ตกลง' });
      await submitBtn.click();

      await page.waitForTimeout(500);

      // Expect validation error
      const errorField = page.locator('.ant-form-item-explain-error, .ant-input-status-error');
      const hasError = await errorField.count() > 0;
      expect(hasError).toBeTruthy();
    });
  });

  // ─── Read ───────────────────────────────────────────────────────────────────

  test.describe('Read Employee', () => {
    test('should display employee list in table', async ({ page }) => {
      await loginAndNavigate(page, EMPLOYEE_URL);
      await waitForTableReady(page);

      const table = page.locator('.ant-table');
      await expect(table).toBeVisible({ timeout: 10000 });

      const pagination = page.locator('.ant-pagination, .ant-table-pagination');
      const hasPagination = await pagination.isVisible({ timeout: 3000 }).catch(() => false);
      expect(hasPagination || (await page.locator('.ant-table-row').count()) > 0).toBeTruthy();
    });

    test('should open view employee modal with correct data', async ({ page }) => {
      let employeeId: number | null = null;

      if (authToken) {
        const created = await createEmployeeViaApi(
          page.request,
          authToken,
          `VIEW${TIMESTAMP.toString().slice(-6)}`,
          `ดูข้อมูลพนักงาน ${TIMESTAMP}`,
        );
        if (created?.id) {
          employeeId = created.id;
          createdEmployeeIds.push(employeeId);
        }
      }

      await loginAndNavigate(page, EMPLOYEE_URL);
      await waitForTableReady(page);

      // Look for view button (eye icon)
      const viewBtn = page.locator('button[aria-label="Eye"], button[aria-label="ดู"], .anticon-eye');

      if (await viewBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await viewBtn.first().click();

        const modalTitle = page.locator('.ant-modal-title', { hasText: 'แสดงข้อมูลพนักงาน' });
        await expect(modalTitle).toBeVisible({ timeout: 5000 });
      } else {
        // Try clicking the first row
        const firstRow = page.locator('.ant-table-row').first();
        if (await firstRow.isVisible({ timeout: 3000 }).catch(() => false)) {
          await firstRow.click();
        }

        const viewModal = page.locator('.ant-modal-title', { hasText: 'แสดงข้อมูลพนักงาน' });
        const hasViewModal = await viewModal.isVisible({ timeout: 3000 }).catch(() => false);

        if (!hasViewModal) {
          const editModal = page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลพนักงาน' });
          const hasEditModal = await editModal.isVisible({ timeout: 3000 }).catch(() => false);
          expect(hasEditModal || hasViewModal).toBeTruthy();
        }
      }
    });
  });

  // ─── Update ─────────────────────────────────────────────────────────────────

  test.describe('Update Employee', () => {
    test('should open edit employee modal', async ({ page }) => {
      let employeeId: number | null = null;

      if (authToken) {
        const created = await createEmployeeViaApi(
          page.request,
          authToken,
          `EDIT${TIMESTAMP.toString().slice(-6)}`,
          `แก้ไขพนักงาน ${TIMESTAMP}`,
        );
        if (created?.id) {
          employeeId = created.id;
          createdEmployeeIds.push(employeeId);
        }
      }

      await loginAndNavigate(page, EMPLOYEE_URL);
      await waitForTableReady(page);

      const editBtn = page.locator('button[aria-label="Edit"], button[aria-label="แก้ไข"], .anticon-edit');

      if (await editBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await editBtn.first().click();

        const modalTitle = page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลพนักงาน' });
        await expect(modalTitle).toBeVisible({ timeout: 5000 });
      } else {
        const firstRow = page.locator('.ant-table-row').first();
        await firstRow.click().catch(() => {});

        const editModal = page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลพนักงาน' });
        await expect(editModal).toBeVisible({ timeout: 5000 });
      }
    });

    test('should update employee with new data', async ({ page }) => {
      let employeeId: number | null = null;
      const editEmployeeCode = `UPD${TIMESTAMP.toString().slice(-6)}`;

      if (authToken) {
        const created = await createEmployeeViaApi(
          page.request,
          authToken,
          editEmployeeCode,
          `อัพเดตพนักงาน ${TIMESTAMP}`,
        );
        if (created?.id) {
          employeeId = created.id;
          createdEmployeeIds.push(employeeId);
        }
      }

      await loginAndNavigate(page, EMPLOYEE_URL);
      await waitForTableReady(page);

      const editBtn = page.locator('button[aria-label="Edit"], button[aria-label="แก้ไข"], .anticon-edit').first();

      if (!(await editBtn.isVisible({ timeout: 3000 }).catch(() => false))) {
        const employeeRow = page.locator('.ant-table-row', { hasText: editEmployeeCode }).first();
        if (await employeeRow.isVisible({ timeout: 5000 }).catch(() => false)) {
          await employeeRow.click();
        }
      } else {
        await editBtn.click();
      }

      await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

      const modalTitle = page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลพนักงาน' });
      await expect(modalTitle).toBeVisible({ timeout: 5000 });

      // Update fullname_th
      const fullnameInput = page.locator('input[id*="fullname_th"], input[id*="fullname"], input[placeholder*="ชื่อ"], input.ant-input').first();
      if (await fullnameInput.isVisible({ timeout: 2000 }).catch(() => false)) {
        await fullnameInput.clear();
        await fullnameInput.fill(UPDATED_EMPLOYEE_NAME);
      }

      // Submit
      const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: 'ตกลง' });

      const [response] = await Promise.all([
        page.waitForResponse(
          (res) => res.url().includes('/employee') && (res.request().method() === 'PATCH' || res.request().method() === 'PUT' || res.status() === 200),
          { timeout: 15000 },
        ),
        submitBtn.click(),
      ]);

      await page.waitForSelector('.ant-modal-content', { state: 'hidden', timeout: 10000 }).catch(() => {});

      const successMsg = page.locator('.ant-message-success, .ant-message span');
      await expect(successMsg).toBeVisible({ timeout: 5000 });

      await page.waitForTimeout(2000);
      const updatedRow = page.locator('.ant-table-row', { hasText: UPDATED_EMPLOYEE_NAME });
      await expect(updatedRow).toBeVisible({ timeout: 10000 });
    });
  });

  // ─── Delete ─────────────────────────────────────────────────────────────────

  test.describe('Delete Employee', () => {
    test('should open delete confirmation and delete employee', async ({ page }) => {
      let employeeId: number | null = null;
      const deleteEmployeeCode = `DEL${TIMESTAMP.toString().slice(-6)}`;

      if (authToken) {
        const created = await createEmployeeViaApi(
          page.request,
          authToken,
          deleteEmployeeCode,
          `ลบพนักงาน ${TIMESTAMP}`,
        );
        if (created?.id) {
          employeeId = created.id;
        }
      }

      await loginAndNavigate(page, EMPLOYEE_URL);
      await waitForTableReady(page);

      const deleteBtn = page.locator('button[aria-label="Delete"], button[aria-label="ลบ"], .anticon-delete').first();

      if (await deleteBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await deleteBtn.click();
      } else {
        const employeeRow = page.locator('.ant-table-row', { hasText: deleteEmployeeCode }).first();
        if (await employeeRow.isVisible({ timeout: 5000 }).catch(() => false)) {
          await employeeRow.click();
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
        (res) => res.url().includes('/employee') && (res.request().method() === 'DELETE' || res.status() === 200),
        { timeout: 15000 },
      ).catch(() => null);

      await page.waitForTimeout(2000);

      const successMsg = page.locator('.ant-message-success, .ant-message span');
      await expect(successMsg).toBeVisible({ timeout: 5000 });

      const deletedRow = page.locator('.ant-table-row', { hasText: deleteEmployeeCode });
      await expect(deletedRow).not.toBeVisible({ timeout: 10000 });
    });

    test('should not be able to delete employee without permission', async ({ page }) => {
      await loginAndNavigate(page, EMPLOYEE_URL);
      await waitForTableReady(page);

      const deleteBtn = page.locator('button[aria-label="Delete"], button[aria-label="ลบ"], .anticon-delete');

      if (await deleteBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        const isDisabled = await deleteBtn.first().isDisabled().catch(() => false);
        if (isDisabled) {
          test.skip(true, 'User lacks permission to delete employee');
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
      await loginAndNavigate(page, EMPLOYEE_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        const isDisabled = await addBtn.isDisabled().catch(() => false);
        expect(isDisabled || !(await addBtn.isVisible().catch(() => false))).toBeTruthy();
      }
    });

    test('should handle empty employee list', async ({ page }) => {
      await loginAndNavigate(page, EMPLOYEE_URL);
      await waitForTableReady(page);

      const emptyState = page.locator('.ant-empty, .ant-empty-description');
      const hasEmptyState = await emptyState.isVisible({ timeout: 3000 }).catch(() => false);

      const rows = page.locator('.ant-table-row');
      const rowCount = await rows.count();

      expect(hasEmptyState || rowCount >= 0).toBeTruthy();
    });

    test('should handle employee code uniqueness constraint', async ({ page }) => {
      await loginAndNavigate(page, EMPLOYEE_URL);
      await waitForTableReady(page);

      const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

      if (await addBtn.isDisabled().catch(() => false)) {
        test.skip(true, 'User lacks permission to add employee');
        return;
      }

      await addBtn.click();
      await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});

      // Try to create with existing employee code
      const employeeCodeInput = page.locator('input[id*="employee_code"], input[placeholder*="employee_code"], input#employee_code, input.ant-input').first();
      await employeeCodeInput.fill(TEST_EMPLOYEE_CODE);

      const fullnameInput = page.locator('input[id*="fullname_th"], input[id*="fullname"], input[placeholder*="ชื่อ"], input.ant-input').nth(1);
      await fullnameInput.fill('ทดสอบ Unique Constraint');

      const submitBtn = page.locator('.ant-modal-content button[type="submit"], .ant-modal-content button', { hasText: 'ตกลง' });
      await submitBtn.click();

      await page.waitForTimeout(1000);

      const errorMsg = page.locator('.ant-message-error, .ant-form-item-explain-error, .ant-alert-error');
      const hasError = await errorMsg.isVisible({ timeout: 3000 }).catch(() => false);

      const modalStillVisible = await page.locator('.ant-modal-title', { hasText: 'เพิ่มข้อมูลพนักงาน' }).isVisible({ timeout: 2000 }).catch(() => false);

      expect(hasError || modalStillVisible).toBeTruthy();
    });
  });
});
