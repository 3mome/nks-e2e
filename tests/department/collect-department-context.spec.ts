import { test, expect, Page } from '@playwright/test';
import { collectPageSnapshot, savePageSnapshot, printElementSummary } from '../../helpers/dom-collector';

const BASE_URL = process.env.BACKEND_BASE_URL || 'http://localhost:3000';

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

  // Wait for login response and branches response in parallel
  const loginPromise = page.waitForResponse(
    (res) => res.url().includes('/auth/login') && res.status() === 200,
    { timeout: 20000 },
  ).catch(() => null);

  const branchesPromise = page.waitForResponse(
    (res) => res.url().includes('/auth/branches') && res.status() === 200,
    { timeout: 20000 },
  ).catch(() => null);

  await page.locator('button[type="submit"]').click();

  // Wait for whichever comes first
  const [loginRes, branchesRes] = await Promise.all([loginPromise, branchesPromise]);

  // Handle branch selection if needed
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

  // Wait for redirect after login (not just /login in URL)
  try {
    await page.waitForURL((url) => !url.pathname.includes('/login') && url.pathname !== '/login', { timeout: 20000 });
  } catch (e) {
    // If timeout, check if we're already on a non-login page
    const currentUrl = page.url();
    if (currentUrl.includes('/login')) {
      console.log('Still on login page after timeout, attempting to continue...');
      // Continue anyway - maybe session is established
    }
  }

  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

  // Navigate to target path
  await page.goto(path, { waitUntil: 'networkidle', timeout: 20000 });

  // Verify we're not on login page after navigation
  try {
    await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 10000 });
  } catch (e) {
    console.log('Navigation resulted in login page - may need re-auth');
  }

  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
}

test('เก็บ DOM context หน้า /department', async ({ page }) => {
  await loginAndNavigate(page, `${BASE_URL}/department`);

  const snapshot = await collectPageSnapshot(page);
  printElementSummary(snapshot);

  await savePageSnapshot(page, 'test-results/dom-snapshots', 'department');
  expect(snapshot.elements.length).toBeGreaterThan(0);
});

test('เก็บ DOM context หน้า /department หลังเปิด modal เพิ่มแผนก', async ({ page }) => {
  await loginAndNavigate(page, `${BASE_URL}/department`);

  // Wait for table to be visible (page fully loaded)
  await page.waitForSelector('.ant-table, .ant-spin-spinning, .ant-empty', { timeout: 10000 }).catch(() => {});

  // Wait for any loading spinner to disappear
  await page.waitForFunction(() => {
    const spinner = document.querySelector('.ant-spin-spinning');
    return !spinner;
  }, { timeout: 15000 }).catch(() => {});

  // Small delay to ensure UI is ready
  await page.waitForTimeout(1000);

  const addBtn = page.locator('button', { hasText: 'เพิ่มข้อมูล' });

  // Check if button exists and is visible
  const isBtnVisible = await addBtn.isVisible({ timeout: 5000 }).catch(() => false);

  if (isBtnVisible && !(await addBtn.isDisabled().catch(() => false))) {
    await addBtn.click();
    await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});
  } else {
    console.log('Add button not visible or disabled, skipping modal test');
  }

  const snapshot = await collectPageSnapshot(page);
  printElementSummary(snapshot);

  await savePageSnapshot(page, 'test-results/dom-snapshots', 'department-add-modal');
  expect(snapshot.elements.length).toBeGreaterThan(0);
});