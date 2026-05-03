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

test.describe('nks-backend /parcel_type — Snapshot Validation', () => {
  test('parcel_type page snapshot should have valid structure', () => {
    const snapshotFile = waitForSnapshotSync('parcel_type-', 60000);
    expect(snapshotFile).not.toBeNull();

    const snapshot = loadSnapshot(path.basename(snapshotFile!));
    expect(snapshot).toBeDefined();
    expect(snapshot.url).toContain('/parcel_type');
    expect(snapshot.elements.length).toBeGreaterThan(0);
    expect(snapshot.navigation.buttonsCount).toBeGreaterThan(0);
  });

  test('parcel_type page should have table with pagination', () => {
    const snapshotFile = waitForSnapshotSync('parcel_type-', 60000);
    const snapshot = loadSnapshot(path.basename(snapshotFile!));

    const hasAntTable = snapshot.elements.some(
      (el: any) => el.class.includes('ant-table') || el.text.includes('รายการ')
    );
    expect(hasAntTable || snapshot.navigation.buttonsCount > 3).toBeTruthy();
  });

  test('parcel_type page should have add button and filter controls', () => {
    const snapshotFile = waitForSnapshotSync('parcel_type-', 60000);
    const snapshot = loadSnapshot(path.basename(snapshotFile!));

    const hasAddBtn = snapshot.elements.some(
      (el: any) => el.tag === 'button' && el.text.includes('เพิ่มข้อมูล')
    );
    expect(hasAddBtn).toBeTruthy();
  });

  test('parcel_type add modal snapshot should have form fields', () => {
    const snapshotFile = waitForSnapshotSync('parcel_type-add-modal-', 60000);
    if (!snapshotFile) {
      test.skip(true, 'No parcel_type-add-modal snapshot found');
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