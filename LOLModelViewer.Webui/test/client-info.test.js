import assert from 'node:assert/strict';
import test from 'node:test';
import { folderFromFiles } from '../src/core/catalog.js';
import { readClientInfo } from '../src/core/client-info.js';

function root(files, name = 'LoL') {
  return folderFromFiles(Object.entries(files).map(([path, value]) => Object.assign(new Blob([value]), {
    webkitRelativePath: `${name}/${path}`,
  })));
}
const version = (channel) => JSON.stringify({ version: `16.23.1234567+branch.releases-16-23.${channel}` });

test('reads Tencent release and version through a directory file list', async () => {
  const info = await readClientInfo(root({
    'GAME/code-metadata.json': version('code.publictencent'),
    'LeagueClient/system.yaml': 'default_region: TENCENT',
  }));
  assert.equal(info.kind, 'cn');
  assert.deepEqual(info.rows, [
    ['服务区', '国服'], ['平台', 'TENCENT'], ['游戏版本', '16.23'], ['构建号', '1234567'],
    ['分支', 'releases-16-23'], ['发布渠道', 'code.publictencent'], ['版本来源', 'Game/code-metadata.json'],
  ]);
});

test('identifies international Taiwan installations regardless of Chinese assets', async () => {
  const info = await readClientInfo(root({
    'Game/code-metadata.json': version('code.public'),
    'system.yaml': 'default_region: "TW2" # Taiwan\r\n',
    'Game/DATA/FINAL/Champions/Ahri.zh_cn.wad.client': '',
  }));
  assert.equal(info.kind, 'global');
  assert.ok(info.rows.some(([key, value]) => key === '平台' && value === 'TW2'));
});

test('uses content version as fallback without guessing a region', async () => {
  const info = await readClientInfo(root({
    'code-metadata.json': 'invalid',
    'content-metadata.json': version('content.release'),
  }, 'Game'));
  assert.equal(info.kind, 'unknown');
  assert.ok(info.rows.some(([key, value]) => key === '游戏版本' && value === '16.23'));
});

test('champion-only directories do not infer a client from localized archives', async () => {
  const info = await readClientInfo(root({ 'Ahri.zh_cn.wad.client': '' }, 'Champions'));
  assert.equal(info.kind, 'unknown');
  assert.deepEqual(info.rows, [['服务区', '服务区未知'], ['游戏版本', '未检测到']]);
});
