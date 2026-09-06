import { test } from 'node:test';
import assert from 'node:assert/strict';
import geometry from '../main/window-geometry.js';

const screen = {
  getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 800, height: 600 } }],
  getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 800, height: 600 } }),
  getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 800, height: 600 } }),
};

test('placeOnScreen clamps oversized and off-screen bounds', () => {
  const result = geometry.placeOnScreen(screen, { x: 700, y: 500, width: 900, height: 700 }, 320, 360);
  assert.deepEqual(result, { x: 0, y: 0, width: 800, height: 600 });
});

test('detachedGeometry keeps valid sizes but drops an invisible position', () => {
  const result = geometry.detachedGeometry(screen, { x: 2000, y: 2000, width: 300, height: 200 }, 180, 120);
  assert.deepEqual(result, { width: 300, height: 200 });
});
