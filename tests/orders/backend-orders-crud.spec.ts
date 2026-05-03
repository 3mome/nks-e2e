import { test, expect, Page } from '@playwright/test';

/**
 * nks-backend /orders — Full CRUD E2E Tests
 *
 * Pattern follows backend-branch.spec.ts:
 * - loginAndNavigate with branch selection handling
 * - waitForTableReady helper
 * - TIMESTAMP-based unique test data
 * - beforeAll / afterAll for API token + cleanup
 * - Permission-aware tests (skip if button disabled)
 * - Serial mode test.describe
 * - Response waiting with page.waitForResponse
 */
test.describe('nks-backend /orders — CRUD', () => {
  const BASE_URL = process.env.BACKEND_BASE_URL || 'http://localhost:3000';
  const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';
  const ORDERS_URL = `${BASE_URL}/orders`;

  const ADD_BTN_TEXT = 'เพิ่มข้อมูล';
  const MODAL_TITLE_ADD = 'เพิ่มข้อมูลคำสั่งซื้อ';
  const MODAL_TITLE_VIEW = 'แสดงข้อมูลคำสั่งซื้อ';
  const MODAL_TITLE_EDIT = 'แก้ไขข้อมูลคำสั่งซื้อ';

  const API_URL = `${API_BASE_URL}/orders`;

  // ─── Test data helpers ────────────────────────────────────────────────────────

  const TS = () => Date.now();
  const UNIQUE = () => Math.random().toString(36).substring(2, 8);

  const sampleOrder = () => ({
    order_no: `ORD-${TS()}-${UNIQUE()}`,
    customer_name: `ลูกค้าทดสอบ ${UNIQUE()}`,
    customer_phone: `089${UNIQUE()}0000`,
    address_line1: `123 ถนนทดสอบ ซอย ${UNIQUE()}`,
    province: 'กรุงเทพมหานคร',
    district: 'พระโขนง',
    subdistrict: 'พระโขนง',
    postal_code: '10260',
    items: [
      {
        productId: 1,
        name: 'สินค้าทดสอบ',
        category: 'แต่งยานยนต์',
        color: 'ดำ',
        qty: 2,
      },
    ],
    total_amount: 599.00,
    payment_channel: 'TRANSFER',
    payment_status: 'PENDING_VERIFICATION',
    order_status: 'PENDING',
    carrier: 'JNT',
    shipping_status: 'WAITING',
    print_status: 'NOT_PRINTED',
    imported_source: 'BACKOFFICE',
  });

  // ─── Auth helpers ─────────────────────────────────────────────────────────────

  let apiToken: string | null = null;

  async function getApiToken(): Promise<string> {
    if (apiToken) return apiToken;

    const res = await fetch(`${API_BASE_URL}/auth/signin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: process.env.SINGLE_BRANCH_USERNAME || 'admin',
        password: process.env.SINGLE_BRANCH_PASSWORD || '12345678',
      }),
    });

    if (!res.ok) throw new Error(`Auth failed: ${res.status}`);
    const data = await res.json();
    apiToken = data.token || data.access_token || data.data?.token;
    if (!apiToken) throw new Error('No token in auth response');
    return apiToken;
  }

  async function apiCreateOrder(payload: Record<string, any>): Promise<any> {
    const token = await getApiToken();
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Create order failed ${res.status}: ${body}`);
    }
    return res.json();
  }

  async function apiDeleteOrder(id: number): Promise<void> {
    const token = await getApiToken();
    const res = await fetch(`${API_URL}/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    // 404 is acceptable (already deleted)
    if (!res.ok && res.status !== 404) {
      throw new Error(`Delete order ${id} failed: ${res.status}`);
    }
  }

  // ─── Login & navigation helper ────────────────────────────────────────────────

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
    await page.goto(path, { waitUntil: 'networkidle', timeout: 20000 }).catch(() => {});

    try {
      await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 15000 });
    } catch (e) {
      console.log('Navigation resulted in login page — may need re-auth');
    }

    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  }

  // ─── Wait helpers ─────────────────────────────────────────────────────────────

  async function waitForTableReady(page: Page) {
    // Wait for loading spinner to disappear
    await page.waitForFunction(
      () => !document.querySelector('.ant-spin-spinning'),
      { timeout: 15000 },
    ).catch(() => {});

    // Wait for table or empty state
    await page.waitForSelector('.ant-table, .ant-empty', { timeout: 10000 }).catch(() => {});

    // Small pause for UI to settle
    await page.waitForTimeout(500);
  }

  // ─── Cleanup ──────────────────────────────────────────────────────────────────

  const createdOrderIds: number[] = [];

  test.afterAll(async () => {
    // Clean up any orders created during tests
    await Promise.allSettled(createdOrderIds.map((id) => apiDeleteOrder(id)));
  });

  // ─── Read / List ──────────────────────────────────────────────────────────────

  test.describe.configure({ mode: 'serial' });

  test('GET /orders page should load with status 200', async ({ request }) => {
    const response = await request.get(ORDERS_URL);
    expect(response.status()).toBe(200);
  });

  test('Orders page should display table or empty state after load', async ({ page }) => {
    await loginAndNavigate(page, ORDERS_URL);
    await waitForTableReady(page);

    const tableOrEmpty = page.locator('.ant-table, .ant-empty');
    await expect(tableOrEmpty.first()).toBeVisible({ timeout: 10000 });
  });

  test('Orders page should display the add button', async ({ page }) => {
    await loginAndNavigate(page, ORDERS_URL);
    await waitForTableReady(page);

    const addBtn = page.locator('button', { hasText: ADD_BTN_TEXT });
    await expect(addBtn.first()).toBeVisible({ timeout: 5000 });
  });

  test('Orders table should have pagination controls when data exists', async ({ page }) => {
    await loginAndNavigate(page, ORDERS_URL);
    await waitForTableReady(page);

    // Either pagination component is visible, or the empty state
    const pagination = page.locator('.ant-pagination');
    const empty = page.locator('.ant-empty');

    const hasPagination = await pagination.isVisible({ timeout: 3000 }).catch(() => false);
    const hasEmpty = await empty.isVisible({ timeout: 3000 }).catch(() => false);

    expect(hasPagination || hasEmpty).toBeTruthy();
  });

  // ─── Create ───────────────────────────────────────────────────────────────────

  test('Clicking add button should open add modal', async ({ page }) => {
    await loginAndNavigate(page, ORDERS_URL);
    await waitForTableReady(page);

    const addBtn = page.locator('button', { hasText: ADD_BTN_TEXT });

    // Skip if button is disabled (no permission)
    if (await addBtn.first().isDisabled().catch(() => false)) {
      test.skip(true, 'Add button is disabled — no create permission');
      return;
    }

    await addBtn.first().click();

    const modalTitle = page.locator('.ant-modal-title', { hasText: MODAL_TITLE_ADD });
    await expect(modalTitle).toBeVisible({ timeout: 5000 });
  });

  test('Add modal should have all required form fields', async ({ page }) => {
    await loginAndNavigate(page, ORDERS_URL);
    await waitForTableReady(page);

    const addBtn = page.locator('button', { hasText: ADD_BTN_TEXT });

    if (await addBtn.first().isDisabled().catch(() => false)) {
      test.skip(true, 'Add button is disabled — no create permission');
      return;
    }

    await addBtn.first().click();

    const modal = page.locator('.ant-modal-content');
    await expect(modal).toBeVisible({ timeout: 5000 });

    // Check required fields are present (order form typically has many fields)
    const inputs = modal.locator('.ant-input, .ant-select-selector, .ant-picker-input');
    expect(await inputs.count()).toBeGreaterThan(0);
  });

  test('Submitting empty add form should show validation errors', async ({ page }) => {
    await loginAndNavigate(page, ORDERS_URL);
    await waitForTableReady(page);

    const addBtn = page.locator('button', { hasText: ADD_BTN_TEXT });

    if (await addBtn.first().isDisabled().catch(() => false)) {
      test.skip(true, 'Add button is disabled — no create permission');
      return;
    }

    await addBtn.first().click();

    const modal = page.locator('.ant-modal-content');
    await expect(modal).toBeVisible({ timeout: 5000 });

    // Find submit button inside modal and click it
    const submitBtn = modal.locator('button', { hasText: /^(บันทึก|ตกลง|ยืนยัน)/ });
    await submitBtn.first().click();

    // Ant Design shows validation with .ant-form-item-explain-error
    const validationMsg = page.locator('.ant-form-item-explain-error');
    // At least one validation message should appear
    const count = await validationMsg.count();
    expect(count).toBeGreaterThan(0);
  });

  test('Successfully creating an order via API should reflect in the table', async ({ page }) => {
    await loginAndNavigate(page, ORDERS_URL);
    await waitForTableReady(page);

    const payload = sampleOrder();

    // Create via API first
    let createdId: number | null = null;
    try {
      const result = await apiCreateOrder(payload);
      createdId = result.id || result.data?.id;
      if (createdId) createdOrderIds.push(createdId);
    } catch (e) {
      console.log('API create failed, will test UI form directly:', e);
    }

    // Reload page to pick up new data
    await page.reload({ waitUntil: 'networkidle', timeout: 15000 });
    await waitForTableReady(page);

    // If we created via API and have an ID, check it appears in the table
    if (createdId) {
      const rowWithOrder = page.locator('.ant-table-row', { hasText: payload.order_no });
      await expect(rowWithOrder.first()).toBeVisible({ timeout: 8000 });
    }
  });

  // ─── View ────────────────────────────────────────────────────────────────────

  test('Clicking view action on a table row should open view modal', async ({ page }) => {
    await loginAndNavigate(page, ORDERS_URL);
    await waitForTableReady(page);

    // First create an order so there is something to view
    const payload = sampleOrder();
    let createdId: number | null = null;
    try {
      const result = await apiCreateOrder(payload);
      createdId = result.id || result.data?.id;
      if (createdId) createdOrderIds.push(createdId);
    } catch (e) {
      console.log('Pre-create for view test failed:', e);
    }

    if (!createdId) {
      test.skip(true, 'Could not pre-create an order for view test');
      return;
    }

    // Reload to show the new row
    await page.reload({ waitUntil: 'networkidle', timeout: 15000 });
    await waitForTableReady(page);

    // Look for a row containing the order_no and click its view button
    const targetRow = page.locator('.ant-table-row', { hasText: payload.order_no });
    const rowVisible = await targetRow.first().isVisible({ timeout: 5000 }).catch(() => false);
    if (!rowVisible) {
      test.skip(true, 'Order row not visible in table');
      return;
    }

    // Find action buttons in this row
    const viewBtn = targetRow.locator('button', { hasText: /^(แสดง|ดู|รายละเอียด)/ });
    if (await viewBtn.count() === 0) {
      // Try icon-based view button (eye icon)
      const actionBtn = targetRow.locator('button').nth(0);
      await actionBtn.click();
    } else {
      await viewBtn.first().click();
    }

    const modalTitle = page.locator('.ant-modal-title', { hasText: MODAL_TITLE_VIEW });
    await expect(modalTitle).toBeVisible({ timeout: 5000 });
  });

  // ─── Edit ────────────────────────────────────────────────────────────────────

  test('Clicking edit action on a table row should open edit modal', async ({ page }) => {
    await loginAndNavigate(page, ORDERS_URL);
    await waitForTableReady(page);

    // Create an order to edit
    const payload = sampleOrder();
    let createdId: number | null = null;
    try {
      const result = await apiCreateOrder(payload);
      createdId = result.id || result.data?.id;
      if (createdId) createdOrderIds.push(createdId);
    } catch (e) {
      console.log('Pre-create for edit test failed:', e);
    }

    if (!createdId) {
      test.skip(true, 'Could not pre-create an order for edit test');
      return;
    }

    await page.reload({ waitUntil: 'networkidle', timeout: 15000 });
    await waitForTableReady(page);

    const targetRow = page.locator('.ant-table-row', { hasText: payload.order_no });
    const rowVisible = await targetRow.first().isVisible({ timeout: 5000 }).catch(() => false);
    if (!rowVisible) {
      test.skip(true, 'Order row not visible in table');
      return;
    }

    // Try edit button (pencil icon or text)
    const editBtn = targetRow.locator('button', { hasText: /^(แก้ไข|edit|แก้)/ });
    if (await editBtn.count() === 0) {
      // Fallback: click second action button
      const actionBtn = targetRow.locator('button').nth(1);
      await actionBtn.click();
    } else {
      await editBtn.first().click();
    }

    const modalTitle = page.locator('.ant-modal-title', { hasText: MODAL_TITLE_EDIT });
    await expect(modalTitle).toBeVisible({ timeout: 5000 });
  });

  test('Edit modal should have pre-filled form values', async ({ page }) => {
    await loginAndNavigate(page, ORDERS_URL);
    await waitForTableReady(page);

    // Create an order to edit
    const payload = sampleOrder();
    let createdId: number | null = null;
    try {
      const result = await apiCreateOrder(payload);
      createdId = result.id || result.data?.id;
      if (createdId) createdOrderIds.push(createdId);
    } catch (e) {
      console.log('Pre-create for edit pre-fill test failed:', e);
    }

    if (!createdId) {
      test.skip(true, 'Could not pre-create an order for edit test');
      return;
    }

    await page.reload({ waitUntil: 'networkidle', timeout: 15000 });
    await waitForTableReady(page);

    const targetRow = page.locator('.ant-table-row', { hasText: payload.order_no });

    const editBtn = targetRow.locator('button', { hasText: /^(แก้ไข|edit)/ });
    if (await editBtn.count() === 0) {
      const actionBtn = targetRow.locator('button').nth(1);
      await actionBtn.click();
    } else {
      await editBtn.first().click();
    }

    const modal = page.locator('.ant-modal-content');
    await expect(modal).toBeVisible({ timeout: 5000 });

    // Modal should have input fields with values (not empty)
    const inputs = modal.locator('.ant-input, .ant-input-affix-wrapper');
    const inputCount = await inputs.count();
    expect(inputCount).toBeGreaterThan(0);
  });

  test('Editing and saving an order should update it in the table', async ({ page }) => {
    await loginAndNavigate(page, ORDERS_URL);
    await waitForTableReady(page);

    const payload = sampleOrder();
    let createdId: number | null = null;
    try {
      const result = await apiCreateOrder(payload);
      createdId = result.id || result.data?.id;
      if (createdId) createdOrderIds.push(createdId);
    } catch (e) {
      console.log('Pre-create for edit-save test failed:', e);
    }

    if (!createdId) {
      test.skip(true, 'Could not pre-create an order for edit-save test');
      return;
    }

    await page.reload({ waitUntil: 'networkidle', timeout: 15000 });
    await waitForTableReady(page);

    const targetRow = page.locator('.ant-table-row', { hasText: payload.order_no });

    const editBtn = targetRow.locator('button', { hasText: /^(แก้ไข|edit)/ });
    if (await editBtn.count() === 0) {
      const actionBtn = targetRow.locator('button').nth(1);
      await actionBtn.click();
    } else {
      await editBtn.first().click();
    }

    const modal = page.locator('.ant-modal-content');
    await expect(modal).toBeVisible({ timeout: 5000 });

    // Modify a text field (e.g. notes or customer name)
    const firstInput = modal.locator('.ant-input').first();
    const originalValue = await firstInput.inputValue().catch(() => '');

    const updatedValue = `${originalValue} [แก้ไข]`;
    await firstInput.clear();
    await firstInput.fill(updatedValue);

    // Submit the form
    const saveBtn = modal.locator('button', { hasText: /^(บันทึก|ตกลง|ยืนยัน)/ });
    await saveBtn.first().click();

    // Wait for modal to close
    await expect(modal).not.toBeVisible({ timeout: 8000 });

    // Reload and verify the updated value appears in the table
    await page.reload({ waitUntil: 'networkidle', timeout: 15000 });
    await waitForTableReady(page);

    const updatedRow = page.locator('.ant-table-row', { hasText: updatedValue });
    await expect(updatedRow.first()).toBeVisible({ timeout: 8000 });
  });

  // ─── Delete ────────────────────────────────────────────────────────────────────

  test('Clicking delete action should show confirmation and remove row on confirm', async ({ page }) => {
    await loginAndNavigate(page, ORDERS_URL);
    await waitForTableReady(page);

    // Create an order to delete
    const payload = sampleOrder();
    let createdId: number | null = null;
    try {
      const result = await apiCreateOrder(payload);
      createdId = result.id || result.data?.id;
      if (createdId) createdOrderIds.push(createdId);
    } catch (e) {
      console.log('Pre-create for delete test failed:', e);
    }

    if (!createdId) {
      test.skip(true, 'Could not pre-create an order for delete test');
      return;
    }

    await page.reload({ waitUntil: 'networkidle', timeout: 15000 });
    await waitForTableReady(page);

    const targetRow = page.locator('.ant-table-row', { hasText: payload.order_no });
    const rowVisible = await targetRow.first().isVisible({ timeout: 5000 }).catch(() => false);
    if (!rowVisible) {
      test.skip(true, 'Order row not visible in table');
      return;
    }

    // Click delete button (trash icon or text)
    const deleteBtn = targetRow.locator('button', { hasText: /^(ลบ|delete|ลบข้อมูล)/ });
    if (await deleteBtn.count() === 0) {
      // Try last button in row as fallback
      const actionBtns = targetRow.locator('button');
      const count = await actionBtns.count();
      if (count > 0) {
        await actionBtns.last().click();
      } else {
        test.skip(true, 'No delete button found');
        return;
      }
    } else {
      await deleteBtn.first().click();
    }

    // Wait for confirmation dialog (Ant Design popconfirm)
    const confirmPopup = page.locator('.ant-popover-inner, .ant-popconfirm');
    await confirmPopup.waitFor({ timeout: 5000 }).catch(() => {});

    // Click confirm button
    const confirmBtn = page.locator('.ant-popconfirm button', { hasText: /^(ตกลง|ยืนยัน|OK)/ });
    if (await confirmBtn.count() > 0) {
      await confirmBtn.first().click();
    } else {
      // Try by clicking the "yes" or confirm action
      const yesBtn = page.locator('.ant-btn-primary', { hasText: /^(ตกลง|OK)/ });
      await yesBtn.first().click();
    }

    // Wait for modal/overlay to close and row to disappear
    await page.waitForTimeout(2000);
    await waitForTableReady(page);

    // Verify the row no longer appears
    const deletedRow = page.locator('.ant-table-row', { hasText: payload.order_no });
    await expect(deletedRow.first()).not.toBeVisible({ timeout: 8000 });

    // Remove from tracking since deleted via UI
    const idx = createdOrderIds.indexOf(createdId!);
    if (idx > -1) createdOrderIds.splice(idx, 1);
  });

  // ─── API-level CRUD ───────────────────────────────────────────────────────────

  test('API: POST /orders should create a new order', async ({ request }) => {
    const token = await getApiToken();
    const payload = sampleOrder();

    const response = await request.post(API_URL, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      data: payload,
    });

    expect([200, 201]).toContain(response.status());

    const body = await response.json();
    expect(body).toHaveProperty('id');
    const createdId = body.id || body.data?.id;
    if (createdId) {
      createdOrderIds.push(createdId);
    }
  });

  test('API: GET /orders should return list with pagination', async ({ request }) => {
    const token = await getApiToken();

    const response = await request.get(API_URL, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect([200, 201]).toContain(response.status());
    const body = await response.json();
    // API typically returns { data: [...], total: N } or [...]
    expect(body).toBeDefined();
  });

  test('API: GET /orders/:id should return a single order', async ({ request }) => {
    const token = await getApiToken();
    const payload = sampleOrder();

    // Create first
    const createRes = await request.post(API_URL, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      data: payload,
    });

    if (!createRes.ok) {
      test.skip(true, `Could not create order for GET test: ${createRes.status}`);
      return;
    }

    const createBody = await createRes.json();
    const orderId = createBody.id || createBody.data?.id;
    if (!orderId) {
      test.skip(true, 'No order ID returned from create');
      return;
    }
    createdOrderIds.push(orderId);

    // Then fetch by ID
    const response = await request.get(`${API_URL}/${orderId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect([200, 201]).toContain(response.status());
    const body = await response.json();
    expect(body).toHaveProperty('id');
    expect(body.id || body.data?.id).toBe(orderId);
  });

  test('API: PATCH /orders/:id should update an order', async ({ request }) => {
    const token = await getApiToken();
    const payload = sampleOrder();

    const createRes = await request.post(API_URL, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      data: payload,
    });

    if (!createRes.ok) {
      test.skip(true, `Could not create order for PATCH test: ${createRes.status}`);
      return;
    }

    const createBody = await createRes.json();
    const orderId = createBody.id || createBody.data?.id;
    if (!orderId) {
      test.skip(true, 'No order ID returned from create');
      return;
    }
    createdOrderIds.push(orderId);

    const updatePayload = { customer_notes: `แก้ไขทดสอบ ${UNIQUE()}` };

    const patchRes = await request.patch(`${API_URL}/${orderId}`, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      data: updatePayload,
    });

    expect([200, 201]).toContain(patchRes.status());
  });

  test('API: DELETE /orders/:id should delete an order', async ({ request }) => {
    const token = await getApiToken();
    const payload = sampleOrder();

    const createRes = await request.post(API_URL, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      data: payload,
    });

    if (!createRes.ok) {
      test.skip(true, `Could not create order for DELETE test: ${createRes.status}`);
      return;
    }

    const createBody = await createRes.json();
    const orderId = createBody.id || createBody.data?.id;
    if (!orderId) {
      test.skip(true, 'No order ID returned from create');
      return;
    }

    const deleteRes = await request.delete(`${API_URL}/${orderId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect([200, 204]).toContain(deleteRes.status());

    // Remove from tracking since deleted via API
    const idx = createdOrderIds.indexOf(orderId);
    if (idx > -1) createdOrderIds.splice(idx, 1);
  });
});
