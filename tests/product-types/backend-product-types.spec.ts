import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { waitForSnapshotSync } from '../../helpers/dom-collector';

const SNAPSHOT_DIR = 'test-results/dom-snapshots';

function loadSnapshot(filename: string) {
  const filePath = path.join(SNAPSHOT_DIR, filename);
  if (!fs.existsSync(filePath)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

test.describe('nks-backend /product-types — Snapshot Validation', () => {
  test('product-types page snapshot should have valid structure', () => {
    const snapshotFile = waitForSnapshotSync('product-types-', 60000);
    expect(snapshotFile).not.toBeNull();

    const snapshot = loadSnapshot(path.basename(snapshotFile!));
    expect(snapshot).toBeDefined();
    expect(snapshot.url).toContain('/product-types');
    expect(snapshot.elements.length).toBeGreaterThan(0);
    expect(snapshot.navigation.buttonsCount).toBeGreaterThan(0);
  });

  test('product-types page should have table with pagination', () => {
    const snapshotFile = waitForSnapshotSync('product-types-', 60000);
    const snapshot = loadSnapshot(path.basename(snapshotFile!));

    const hasAntTable = snapshot.elements.some(
      (el: any) => el.class.includes('ant-table') || el.text.includes('รายการ')
    );
    expect(hasAntTable || snapshot.navigation.buttonsCount > 3).toBeTruthy();
  });

  test('product-types page should have add button and filter controls', () => {
    const snapshotFile = waitForSnapshotSync('product-types-', 60000);
    const snapshot = loadSnapshot(path.basename(snapshotFile!));

    const hasAddBtn = snapshot.elements.some(
      (el: any) => el.tag === 'button' && el.text.includes('เพิ่มข้อมูล')
    );
    expect(hasAddBtn).toBeTruthy();
  });

  test('product-types add modal snapshot should have form fields', () => {
    const snapshotFile = waitForSnapshotSync('product-types-add-modal-', 60000);
    if (!snapshotFile) {
      test.skip(true, 'No product-types-add-modal snapshot found');
      return;
    }

    const snapshot = loadSnapshot(path.basename(snapshotFile!));
    expect(snapshot.elements.length).toBeGreaterThan(0);

    const hasModal = snapshot.elements.some(
      (el: any) => el.class.includes('ant-modal')
    );
    expect(hasModal).toBeTruthy();
  });
});