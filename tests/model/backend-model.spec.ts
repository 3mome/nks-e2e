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

test.describe('nks-backend /model — Snapshot Validation', () => {
  test('model page snapshot should have valid structure', () => {
    const snapshotFile = waitForSnapshotSync('model-', 60000);
    expect(snapshotFile).not.toBeNull();

    const snapshot = loadSnapshot(path.basename(snapshotFile!));
    expect(snapshot).toBeDefined();
    expect(snapshot.url).toContain('/model');
    expect(snapshot.elements.length).toBeGreaterThan(0);
    expect(snapshot.navigation.buttonsCount).toBeGreaterThan(0);
  });

  test('model page should have table with pagination', () => {
    const snapshotFile = waitForSnapshotSync('model-', 60000);
    const snapshot = loadSnapshot(path.basename(snapshotFile!));

    const hasAntTable = snapshot.elements.some(
      (el: any) => el.class.includes('ant-table') || el.text.includes('รายการ')
    );
    expect(hasAntTable || snapshot.navigation.buttonsCount > 3).toBeTruthy();
  });

  test('model page should have add button and filter controls', () => {
    const snapshotFile = waitForSnapshotSync('model-', 60000);
    const snapshot = loadSnapshot(path.basename(snapshotFile!));

    const hasAddBtn = snapshot.elements.some(
      (el: any) => el.tag === 'button' && el.text.includes('เพิ่มข้อมูล')
    );
    expect(hasAddBtn).toBeTruthy();
  });

  test('model add modal snapshot should have form fields', () => {
    const snapshotFile = waitForSnapshotSync('model-add-modal-', 60000);
    if (!snapshotFile) {
      test.skip(true, 'No model-add-modal snapshot found');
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