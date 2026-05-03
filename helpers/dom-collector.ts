import type { Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';

const SNAPSHOT_DIR = 'test-results/dom-snapshots';

/**
 * Synchronously wait for a snapshot file matching the pattern to appear (for parallel test coordination).
 * Uses polling to wait for the file to be created by collect tests.
 */
export function waitForSnapshotSync(pattern: string, timeoutMs: number = 30000): string | null {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!fs.existsSync(SNAPSHOT_DIR)) {
      fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
    }
    const files = fs.readdirSync(SNAPSHOT_DIR);
    const match = files.find(f => f.startsWith(pattern) && f.endsWith('.json'));
    if (match) {
      return path.join(SNAPSHOT_DIR, match);
    }
    // Sleep 500ms before retrying
    const start = Date.now();
    while (Date.now() - start < 500) {
      // busy wait
    }
  }
  return null;
}

/**
 * Payload ที่เก็บได้จากหน้าเว็บ
 */
export interface ElementInfo {
  tag: string;
  text: string;
  id: string;
  class: string;
  name: string | null;
  placeholder: string | null;
  type: string | null;
  href: string | null;
  role: string | null;
  ariaLabel: string | null;
  isVisible: boolean;
  isDisabled: boolean;
  rect: { x: number; y: number; width: number; height: number } | null;
}

export interface PageSnapshot {
  url: string;
  title: string;
  html: string;
  timestamp: string;
  viewport: { width: number; height: number } | null;
  elements: ElementInfo[];
  forms: {
    id: string | null;
    name: string | null;
    action: string | null;
    method: string | null;
    inputs: string[];
    buttons: string[];
  }[];
  navigation: {
    linksCount: number;
    buttonsCount: number;
    inputsCount: number;
    formsCount: number;
  };
}

/**
 * ดึงข้อมูล interactive elements จาก DOM
 */
async function extractElements(page: Page): Promise<ElementInfo[]> {
  return page.evaluate(() => {
    const selectors = ['button', 'input', 'select', 'textarea', 'a', 'area', 'form'];

    const elements: ElementInfo[] = [];

    selectors.forEach((selector) => {
      document.querySelectorAll(selector).forEach((el) => {
        const rect = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);

        elements.push({
          tag: el.tagName.toLowerCase(),
          text: el.textContent?.trim() ?? '',
          id: (el as HTMLElement).id || '',
          class: (el as HTMLElement).className || '',
          name: (el as HTMLInputElement).name || null,
          placeholder: (el as HTMLInputElement).placeholder || null,
          type: (el as HTMLInputElement).type || null,
          href: (el as HTMLAnchorElement).href || null,
          role: (el as HTMLElement).getAttribute('role') || null,
          ariaLabel: (el as HTMLElement).getAttribute('aria-label') || null,
          isVisible: style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0,
          isDisabled: (el as HTMLButtonElement).disabled || (el as HTMLInputElement).disabled || false,
          rect: rect.width > 0 && rect.height > 0
            ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
            : null,
        });
      });
    });

    return elements;
  });
}

/**
 * ดึงข้อมูล forms จาก DOM
 */
async function extractForms(page: Page) {
  return page.evaluate(() => {
    const forms = document.querySelectorAll('form');
    return Array.from(forms).map((form) => {
      const inputs = Array.from(form.querySelectorAll('input, select, textarea'))
        .map((el) => (el as HTMLInputElement).name || el.id || el.tagName.toLowerCase());
      const buttons = Array.from(form.querySelectorAll('button'))
        .map((btn) => btn.textContent?.trim() || '');

      return {
        id: form.id || null,
        name: (form as HTMLFormElement).name || null,
        action: (form as HTMLFormElement).action || null,
        method: (form as HTMLFormElement).method || null,
        inputs,
        buttons,
      };
    });
  });
}

/**
 * เก็บ PageSnapshot จากหน้าปัจจุบัน
 */
export async function collectPageSnapshot(page: Page): Promise<PageSnapshot> {
  const [elements, forms] = await Promise.all([
    extractElements(page),
    extractForms(page),
  ]);

  const visibleElements = elements.filter((el) => el.isVisible);

  return {
    url: page.url(),
    title: await page.title(),
    html: await page.content(),
    timestamp: new Date().toISOString(),
    viewport: page.viewportSize(),
    elements: visibleElements,
    forms,
    navigation: {
      linksCount: visibleElements.filter((el) => el.tag === 'a' && el.href).length,
      buttonsCount: visibleElements.filter((el) => el.tag === 'button').length,
      inputsCount: visibleElements.filter((el) => el.tag === 'input').length,
      formsCount: forms.length,
    },
  };
}

/**
 * บันทึก PageSnapshot เป็น JSON file
 */
export async function savePageSnapshot(
  page: Page,
  outputPath: string,
  label?: string,
): Promise<PageSnapshot> {
  const snapshot = await collectPageSnapshot(page);

  const filename = label
    ? `${label}-${Date.now()}.json`
    : `snapshot-${Date.now()}.json`;

  const filepath = path.join(outputPath, filename);

  fs.mkdirSync(outputPath, { recursive: true });
  fs.writeFileSync(filepath, JSON.stringify(snapshot, null, 2));

  console.log(`[dom-collector] Saved snapshot: ${filepath}`);
  console.log(`[dom-collector] URL: ${snapshot.url}`);
  console.log(`[dom-collector] Elements: ${snapshot.navigation.buttonsCount} buttons, ${snapshot.navigation.inputsCount} inputs, ${snapshot.navigation.linksCount} links`);

  return snapshot;
}

/**
 * พิมพ์ element summary ไปที่ console
 */
export function printElementSummary(snapshot: PageSnapshot): void {
  console.log('\n=== Page Elements Summary ===');
  console.log(`URL: ${snapshot.url}`);
  console.log(`Title: ${snapshot.title}`);
  console.log(`\n--- Interactive Elements (${snapshot.elements.length} visible) ---`);

  const byTag: Record<string, ElementInfo[]> = {};
  snapshot.elements.forEach((el) => {
    if (!byTag[el.tag]) byTag[el.tag] = [];
    byTag[el.tag].push(el);
  });

  for (const [tag, els] of Object.entries(byTag)) {
    console.log(`\n[${tag.toUpperCase()}] (${els.length})`);
    els.forEach((el, i) => {
      const selector = el.id ? `#${el.id}` : el.name ? `[name="${el.name}"]` : el.placeholder ? `[placeholder="${el.placeholder}"]` : `text="${el.text.slice(0, 30)}"`;
      const meta: string[] = [];
      if (el.type) meta.push(`type=${el.type}`);
      if (el.isDisabled) meta.push('DISABLED');
      if (el.href && tag === 'a') meta.push(`href="${el.href}"`);
      console.log(`  ${i + 1}. ${selector} ${meta.length ? `(${meta.join(', ')})` : ''}`);
    });
  }

  if (snapshot.forms.length > 0) {
    console.log(`\n--- Forms (${snapshot.forms.length}) ---`);
    snapshot.forms.forEach((form, i) => {
      console.log(`  ${i + 1}. form#${form.id || 'no-id'} [${form.method}] ${form.action || ''}`);
      console.log(`     inputs: ${form.inputs.join(', ')}`);
      console.log(`     buttons: ${form.buttons.join(', ')}`);
    });
  }

  console.log('\n');
}

/**
 * สร้าง Playwright selector ที่ unique จาก element
 */
export function suggestSelector(el: ElementInfo): string {
  if (el.id) return `#${el.id}`;
  if (el.name) return `[name="${el.name}"]`;
  if (el.placeholder) return `[placeholder="${el.placeholder}"]`;
  if (el.tag === 'a' && el.href) return `a[href="${el.href}"]`;
  if (el.tag === 'button' && el.text) return `button:has-text("${el.text.slice(0, 50)}")`;
  if (el.tag === 'input' && el.type) return `input[type="${el.type}"]`;
  return el.tag;
}
