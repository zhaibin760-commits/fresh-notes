import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBezelMap } from '../r/liquid-glass.js';

function pixelAt(map, x, y) {
  const i = (y * map.width + x) * 4;
  return [map.data[i], map.data[i + 1], map.data[i + 2], map.data[i + 3]];
}

test('buildBezelMap 返回正确尺寸与 RGBA 缓冲区长度', () => {
  const map = buildBezelMap(130, 48, 12);
  assert.equal(map.width, 130);
  assert.equal(map.height, 48);
  assert.equal(map.data instanceof Uint8ClampedArray, true);
  assert.equal(map.data.length, 130 * 48 * 4);
});

test('buildBezelMap 中心区域保持中性值 (128, 128, 128, 255) 不扭曲文字', () => {
  const map = buildBezelMap(130, 48, 12);
  const center = pixelAt(map, Math.floor(map.width / 2), Math.floor(map.height / 2));
  assert.deepEqual(center, [128, 128, 128, 255]);
});

test('buildBezelMap 胶囊四边呈对称反向位移', () => {
  const map = buildBezelMap(130, 48, 12);
  const midY = Math.floor(map.height / 2);
  const midX = Math.floor(map.width / 2);

  const left = pixelAt(map, 2, midY);
  const right = pixelAt(map, map.width - 3, midY);
  assert.ok(left[0] > 128, `左侧 R 应 > 128，实际 ${left[0]}`);
  assert.ok(right[0] < 128, `右侧 R 应 < 128，实际 ${right[0]}`);
  assert.equal(left[3], 255);
  assert.equal(right[3], 255);

  const top = pixelAt(map, midX, 2);
  const bottom = pixelAt(map, midX, map.height - 3);
  assert.ok(top[1] > 128, `顶部 G 应 > 128，实际 ${top[1]}`);
  assert.ok(bottom[1] < 128, `底部 G 应 < 128，实际 ${bottom[1]}`);
});

test('buildBezelMap 对极小/零/负输入安全兜底无 NaN', () => {
  for (const [w, h, bezel] of [[0, 0, 0], [-5, 10, -2], [1, 1, 12]]) {
    const map = buildBezelMap(w, h, bezel);
    assert.ok(map.width >= 1);
    assert.ok(map.height >= 1);
    assert.equal(map.data.length, map.width * map.height * 4);
    for (const v of map.data) assert.ok(Number.isFinite(v));
  }
});
