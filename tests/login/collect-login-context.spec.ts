import { test, expect } from '@playwright/test';
import { collectPageSnapshot, savePageSnapshot, printElementSummary } from '../../helpers/dom-collector';

const BASE_URL = process.env.BACKEND_BASE_URL || 'http://localhost:3000';

test('เก็บ DOM context หน้า /login', async ({ page }) => {
  await page.goto(`${BASE_URL}/login`);

  const snapshot = await collectPageSnapshot(page);
  printElementSummary(snapshot);

  await savePageSnapshot(page, 'test-results/dom-snapshots', 'login');
  expect(snapshot.elements.length).toBeGreaterThan(0);
});

test('เก็บ DOM context หน้า /login หลังเปิด modal ลืมรหัสผ่าน', async ({ page }) => {
  await page.goto(`${BASE_URL}/login`);

  const forgotLink = page.locator('a', { hasText: 'ลืมรหัสผ่าน?' });
  if (await forgotLink.isVisible()) {
    await forgotLink.click();
    await page.waitForSelector('.ant-modal-content', { timeout: 5000 }).catch(() => {});
  }

  const snapshot = await collectPageSnapshot(page);
  printElementSummary(snapshot);

  await savePageSnapshot(page, 'test-results/dom-snapshots', 'login-forgot-password-modal');
  expect(snapshot.elements.length).toBeGreaterThan(0);
});
