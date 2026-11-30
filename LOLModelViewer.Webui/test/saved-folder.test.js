import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorizeFolder } from '../src/core/saved-folder.js';

test('启动恢复仅检查只读权限，不弹出授权请求', async () => {
  const handle = {
    async queryPermission(options) {
      assert.deepEqual(options, { mode: 'read' });
      return 'prompt';
    },
    requestPermission() { assert.fail('启动时不能请求授权'); },
  };
  assert.equal(await authorizeFolder(handle, false), false);
  handle.queryPermission = async () => 'granted';
  assert.equal(await authorizeFolder(handle, false), true);
});

test('按钮点击直接请求只读权限，拒绝时不扫描目录', async () => {
  const calls = [];
  const handle = {
    queryPermission() { assert.fail('手动授权前不能等待权限查询'); },
    async requestPermission(options) { calls.push(options); return 'denied'; },
  };
  const result = authorizeFolder(handle, true);
  assert.deepEqual(calls, [{ mode: 'read' }]);
  assert.equal(await result, false);
});
