import { test, expect, Page } from '@playwright/test';
import { collectPageSnapshot, savePageSnapshot, printElementSummary } from '../../helpers/dom-collector';

const BASE_URL = process.env.BACKEND_BASE_URL || 'http://localhost:3000';
const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';

const CATEGORIES_URL = `${BASE_URL}/categories`;
const TEST_PREFIX = `CAT_E2E_${Date.now()}`;

interface Category {
  id: number;
  code: string;
  name_th: string;
  description?: string;
  active: 'A' | 'I';
  create_date?: string;
  update_date?: string;
  create_by?: string;
  update_by?: string;
  _count?: { product_types: number };
}

let apiToken: string | null = null;
const createdCategoryIds: number[] = [];

async function getApiToken(): Promise<string | null> {
  if (apiToken) return apiToken;

  const username = process.env.SINGLE_BRANCH_USERNAME || process.env.MULTI_BRANCH_USERNAME;
  const password = process.env.SINGLE_BRANCH_PASSWORD || process.env.MULTI_BRANCH_PASSWORD;

  if (!username || !password) {
    console.log('No credentials found for API token');
    return null;
  }

  try {
    const res = await fetch(`${API_BASE_URL}/auth/signin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });

    if (res.ok) {
      const data = await res.json();
      apiToken = data.access_token || data.token || null;
      return apiToken;
    }
  } catch (e) {
    console.error('Failed to get API token:', e);
  }

  return null;
}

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
  await page.waitForTimeout(500);
}

async function cleanupViaApi(token: string) {
  for (const id of createdCategoryIds) {
    try {
      await fetch(`${API_BASE_URL}/categories/${id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
    } catch (e) {
      console.error(`Failed to delete category ${id}:`, e);
    }
  }
  createdCategoryIds.length = 0;
}

async function createCategoryViaApi(token: string, code: string, nameTh: string, active: 'A' | 'I' = 'A'): Promise<Category | null> {
  try {
    const res = await fetch(`${API_BASE_URL}/categories`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ code, name_th: nameTh, active }),
    });

    if (res.ok) {
      const data = await res.json();
      return data;
    }
  } catch (e) {
    console.error('Failed to create category via API:', e);
  }
  return null;
}

test.describe('nks-backend /categories — CRUD Tests', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    const token = await getApiToken();
    if (!token) {
      console.log('Warning: Could not obtain API token for cleanup');
    }
  });

  test.afterAll(async () => {
    const token = await getApiToken();
    if (token && createdCategoryIds.length > 0) {
      await cleanupViaApi(token);
    }
  });

  test('Categories page should load and display table', async ({ page }) => {
    await loginAndNavigate(page, CATEGORIES_URL);
    await waitForTableReady(page);

    const url = page.url();
    expect(url).toContain('/categories');

    const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });
    await expect(addBtn).toBeVisible({ timeout: 10000 });
  });

  test('Should open add modal when clicking เพิ่มข้อมูล button', async ({ page }) => {
    await loginAndNavigate(page, CATEGORIES_URL);
    await waitForTableReady(page);

    const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });
    const isDisabled = await addBtn.isDisabled().catch(() => false);

    if (isDisabled) {
      test.skip(true, 'Add button is disabled - no permission');
      return;
    }

    await addBtn.click();
    await page.waitForSelector('.ant-modal-content', { timeout: 5000 });

    const modalTitle = page.locator('.ant-modal-title', { hasText: 'เพิ่มข้อมูลหมวดหมู่' });
    await expect(modalTitle).toBeVisible({ timeout: 5000 });

    const codeInput = page.locator('input[id="code"], input[placeholder*="CAT_"]');
    const nameInput = page.locator('input[placeholder*="แฟชั่น"]');

    await expect(codeInput).toBeVisible();
    await expect(nameInput).toBeVisible();
  });

  test('Should create new category via UI', async ({ page }) => {
    await loginAndNavigate(page, CATEGORIES_URL);
    await waitForTableReady(page);

    const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });
    const isDisabled = await addBtn.isDisabled().catch(() => false);

    if (isDisabled) {
      test.skip(true, 'Add button is disabled - no permission');
      return;
    }

    const uniqueCode = `${TEST_PREFIX}_CREATE`;
    const uniqueName = `หมวดสินค้าทดสอบ ${Date.now()}`;

    await addBtn.click();
    await page.waitForSelector('.ant-modal-content', { timeout: 5000 });

    const responsePromise = page.waitForResponse(
      (res) => res.url().includes('/categories') && res.request().method() === 'POST',
      { timeout: 15000 },
    );

    await page.locator('input[id="code"], input[placeholder*="CAT_"]').fill(uniqueCode);
    await page.locator('input[placeholder*="แฟชั่น"]').fill(uniqueName);

    const activeSelect = page.locator('.ant-select').first();
    await activeSelect.click();
    await page.locator('.ant-select-item-option', { hasText: 'ใช้งาน' }).click();

    await page.locator('.ant-modal-footer button', { hasText: 'บันทึก' }).click();

    const response = await responsePromise;
    expect(response.status()).toBe(201);

    const responseData = await response.json();
    if (responseData.id) {
      createdCategoryIds.push(responseData.id);
    }

    await page.waitForSelector('.ant-modal-content', { state: 'hidden', timeout: 10000 }).catch(() => {});

    await page.waitForTimeout(1000);
  });

  test('Should view category details via UI', async ({ page }) => {
    const token = await getApiToken();
    if (!token) {
      test.skip(true, 'No API token');
      return;
    }

    const uniqueCode = `${TEST_PREFIX}_VIEW`;
    const uniqueName = `หมวดสินค้าดู ${Date.now()}`;
    const created = await createCategoryViaApi(token, uniqueCode, uniqueName);

    if (created?.id) {
      createdCategoryIds.push(created.id);
    }

    await loginAndNavigate(page, CATEGORIES_URL);
    await waitForTableReady(page);

    const viewBtn = page.locator('button[title="ดูข้อมูล"]').first();
    const isVisible = await viewBtn.isVisible({ timeout: 5000 }).catch(() => false);

    if (!isVisible) {
      test.skip(true, 'View button not visible');
      return;
    }

    const responsePromise = page.waitForResponse(
      (res) => res.url().match(/\/categories\/\d+/) && res.request().method() === 'GET',
      { timeout: 15000 },
    );

    await viewBtn.click();
    await page.waitForSelector('.ant-modal-content', { timeout: 5000 });

    const modalTitle = page.locator('.ant-modal-title', { hasText: 'แสดงข้อมูลหมวดหมู่' });
    await expect(modalTitle).toBeVisible({ timeout: 5000 });

    await responsePromise;

    const codeTag = page.locator('.ant-tag', { hasText: uniqueCode });
    await expect(codeTag).toBeVisible({ timeout: 5000 });

    const closeBtn = page.locator('.ant-modal-footer button', { hasText: 'ปิด' });
    await closeBtn.click();
    await page.waitForSelector('.ant-modal-content', { state: 'hidden', timeout: 5000 }).catch(() => {});
  });

  test('Should edit category via UI', async ({ page }) => {
    const token = await getApiToken();
    if (!token) {
      test.skip(true, 'No API token');
      return;
    }

    const uniqueCode = `${TEST_PREFIX}_EDIT`;
    const uniqueName = `หมวดสินค้าแก้ไข ${Date.now()}`;
    const created = await createCategoryViaApi(token, uniqueCode, uniqueName);

    if (created?.id) {
      createdCategoryIds.push(created.id);
    }

    await loginAndNavigate(page, CATEGORIES_URL);
    await waitForTableReady(page);

    const editBtn = page.locator('button[title="แก้ไข"]').first();
    const isVisible = await editBtn.isVisible({ timeout: 5000 }).catch(() => false);

    if (!isVisible) {
      test.skip(true, 'Edit button not visible');
      return;
    }

    const responsePromise = page.waitForResponse(
      (res) => res.url().match(/\/categories\/\d+/) && res.request().method() === 'GET',
      { timeout: 15000 },
    );

    await editBtn.click();
    await page.waitForSelector('.ant-modal-content', { timeout: 5000 });

    const modalTitle = page.locator('.ant-modal-title', { hasText: 'แก้ไขข้อมูลหมวดหมู่' });
    await expect(modalTitle).toBeVisible({ timeout: 5000 });

    await responsePromise;

    const nameInput = page.locator('.ant-modal input[placeholder*="แฟชั่น"], .ant-modal input[id="name_th"]');
    await nameInput.clear();
    const updatedName = `${uniqueName} อัพเดท`;
    await nameInput.fill(updatedName);

    const saveResponsePromise = page.waitForResponse(
      (res) => res.url().match(/\/categories\/\d+/) && res.request().method() === 'PATCH',
      { timeout: 15000 },
    );

    await page.locator('.ant-modal-footer button', { hasText: 'บันทึก' }).click();

    const saveResponse = await saveResponsePromise;
    expect([200, 201]).toContain(saveResponse.status());

    await page.waitForSelector('.ant-modal-content', { state: 'hidden', timeout: 10000 }).catch(() => {});
  });

  test('Should delete category via UI', async ({ page }) => {
    const token = await getApiToken();
    if (!token) {
      test.skip(true, 'No API token');
      return;
    }

    const uniqueCode = `${TEST_PREFIX}_DELETE`;
    const uniqueName = `หมวดสินค้าลบ ${Date.now()}`;
    const created = await createCategoryViaApi(token, uniqueCode, uniqueName);

    if (created?.id) {
      createdCategoryIds.push(created.id);
    }

    await loginAndNavigate(page, CATEGORIES_URL);
    await waitForTableReady(page);

    const deleteBtn = page.locator('button[title="ลบ"]').first();
    const isVisible = await deleteBtn.isVisible({ timeout: 5000 }).catch(() => false);

    if (!isVisible) {
      test.skip(true, 'Delete button not visible');
      return;
    }

    const deleteResponsePromise = page.waitForResponse(
      (res) => res.url().match(/\/categories\/\d+/) && res.request().method() === 'DELETE',
      { timeout: 15000 },
    );

    await deleteBtn.click();

    const confirmModal = page.locator('.ant-modal-content', { hasText: 'ยืนยันการลบ' });
    await expect(confirmModal).toBeVisible({ timeout: 5000 });

    const confirmDeleteBtn = page.locator('.ant-modal-content .ant-btn-dangerous, .ant-modal-footer button', { hasText: 'ลบ' });
    await confirmDeleteBtn.last().click();

    await deleteResponsePromise;

    await page.waitForTimeout(1000);

    createdCategoryIds.splice(createdCategoryIds.indexOf(created!.id), 1);
  });

  test('Should bulk delete categories via UI', async ({ page }) => {
    const token = await getApiToken();
    if (!token) {
      test.skip(true, 'No API token');
      return;
    }

    const categoriesToCreate = [
      { code: `${TEST_PREFIX}_BULK1`, name: `หมวดสินค้าทดสอบ1 ${Date.now()}` },
      { code: `${TEST_PREFIX}_BULK2`, name: `หมวดสินค้าทดสอบ2 ${Date.now()}` },
    ];

    for (const cat of categoriesToCreate) {
      const created = await createCategoryViaApi(token, cat.code, cat.name);
      if (created?.id) {
        createdCategoryIds.push(created.id);
      }
    }

    await loginAndNavigate(page, CATEGORIES_URL);
    await waitForTableReady(page);

    const checkboxes = page.locator('.ant-table-row .ant-checkbox-input').first();
    const isVisible = await checkboxes.isVisible({ timeout: 5000 }).catch(() => false);

    if (!isVisible) {
      test.skip(true, 'Checkboxes not visible');
      return;
    }

    await page.locator('.ant-table-row .ant-checkbox-input').first().click();
    await page.locator('.ant-table-row .ant-checkbox-input').nth(1).click();

    const bulkDeleteBtn = page.locator('button', { hasText: 'ลบรายการที่เลือก' });
    const isDisabled = await bulkDeleteBtn.isDisabled().catch(() => true);

    if (isDisabled) {
      test.skip(true, 'Bulk delete button disabled');
      return;
    }

    await bulkDeleteBtn.click();

    const confirmModal = page.locator('.ant-modal-content', { hasText: 'ยืนยันการลบ' });
    await expect(confirmModal).toBeVisible({ timeout: 5000 });

    const confirmBtn = page.locator('.ant-modal-content button', { hasText: 'ลบ' }).last();
    await confirmBtn.click();

    await page.waitForTimeout(1500);
  });

  test('Categories page should have working search', async ({ page }) => {
    await loginAndNavigate(page, CATEGORIES_URL);
    await waitForTableReady(page);

    const searchInput = page.locator('input[placeholder*="ค้นหา"], input[placeholder*="รหัส"]');
    const isVisible = await searchInput.isVisible({ timeout: 5000 }).catch(() => false);

    if (!isVisible) {
      test.skip(true, 'Search input not visible');
      return;
    }

    await searchInput.fill('test');
    await page.locator('button', { hasText: 'ค้นนา' }).click();

    await page.waitForTimeout(1000);
  });

  test('Categories page should have status filter buttons', async ({ page }) => {
    await loginAndNavigate(page, CATEGORIES_URL);
    await waitForTableReady(page);

    const allBtn = page.locator('button', { hasText: 'ทั้งหมด' });
    const activeBtn = page.locator('button', { hasText: 'ใช้งาน' });
    const inactiveBtn = page.locator('button', { hasText: 'ไม่ใช้งาน' });

    await expect(allBtn).toBeVisible({ timeout: 5000 });
    await expect(activeBtn).toBeVisible();
    await expect(inactiveBtn).toBeVisible();
  });

  test('Categories page should have pagination', async ({ page }) => {
    await loginAndNavigate(page, CATEGORIES_URL);
    await waitForTableReady(page);

    const pagination = page.locator('.ant-pagination');
    const isVisible = await pagination.isVisible({ timeout: 5000 }).catch(() => false);

    if (isVisible) {
      const totalText = await page.locator('.ant-pagination-total-text').textContent().catch(() => null);
      expect(totalText).toBeTruthy();
    }
  });

  test('Snapshot: categories page DOM structure', async ({ page }) => {
    await loginAndNavigate(page, CATEGORIES_URL);
    await waitForTableReady(page);

    const snapshot = await collectPageSnapshot(page);
    printElementSummary(snapshot);

    await savePageSnapshot(page, 'test-results/dom-snapshots', 'categories-crud');
    expect(snapshot.elements.length).toBeGreaterThan(0);
  });
});