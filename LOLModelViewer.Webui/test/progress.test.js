import test from 'node:test';
import assert from 'node:assert/strict';
import { percentOf } from '../src/progress.js';

test('percentOf 在给定总数时返回整数百分比', () => {
  assert.equal(percentOf(0, 12), 0);
  assert.equal(percentOf(3, 12), 25);
  assert.equal(percentOf(12, 12), 100);
  assert.equal(percentOf(1, 3), 33);
  assert.equal(percentOf(2, 3), 67);
});

test('percentOf 缺少总数时返回 null，越界值会被钳制', () => {
  assert.equal(percentOf(5, 0), null);
  assert.equal(percentOf(5, undefined), null);
  assert.equal(percentOf(5, null), null);
  assert.equal(percentOf(undefined, 12), 0);
  assert.equal(percentOf(20, 12), 100);
  assert.equal(percentOf(-4, 12), 0);
});
