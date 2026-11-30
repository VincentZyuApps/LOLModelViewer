import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSkn } from '../src/core/skn.js';

function mesh({ flags = 0, base = 0, localIndex = 2 } = {}) {
  const stride = 52, count = base + 3, prefix = flags & 1 ? 5 : 0;
  const headerEnd = 96 + 56;
  const indices = headerEnd + prefix, vertices = indices + 6;
  const bytes = new Uint8Array(vertices + count * stride + 12);
  const v = new DataView(bytes.buffer);
  const u32 = (p, n) => v.setUint32(p, n, true);
  const u16 = (p, n) => v.setUint16(p, n, true);
  const f32 = (p, n) => v.setFloat32(p, n, true);
  u32(0, 0x00112233); u16(4, 4); u16(6, 1); u32(8, 1);
  u32(76, base); u32(80, 3); u32(88, 3);
  u32(92, flags); u32(96, 3); u32(100, count); u32(104, stride);
  if (prefix) { u16(headerEnd, 3); bytes.fill(255, headerEnd + 2, indices); }
  u16(indices + 2, 1); u16(indices + 4, localIndex);
  f32(vertices + (base + 1) * stride, 1);
  f32(vertices + (base + 2) * stride + 4, 1);
  return { bytes, vertices, f32 };
}

test('SKN 跳过奇数长度蒙皮块并把局部 u16 索引转换为全局 u32', () => {
  const { bytes } = mesh({ flags: 3, base: 65536 });
  const result = parseSkn(bytes);
  assert.ok(result.indices instanceof Uint32Array);
  assert.deepEqual([...result.indices], [65536, 65537, 65538]);
  assert.equal(result.position[65537 * 3], 1);
  assert.throws(() => parseSkn(bytes.subarray(0, 152)), /截断/);
  assert.throws(() => parseSkn(mesh({ flags: 2, localIndex: 3 }).bytes), /索引越界/);
});

test('SKN 只重建坏法线，保留有效法线和位置、UV 校验', () => {
  const { bytes, vertices, f32 } = mesh();
  f32(vertices + 32, NaN);
  f32(vertices + 52 + 36, 1);
  assert.deepEqual([...parseSkn(bytes).normal.slice(0, 6)], [0, 0, 1, 0, 1, 0]);
  for (const fieldOffset of [0, 44]) {
    f32(vertices + fieldOffset, Infinity);
    assert.throws(() => parseSkn(bytes), /非有限顶点/);
    f32(vertices + fieldOffset, 0);
  }
});
