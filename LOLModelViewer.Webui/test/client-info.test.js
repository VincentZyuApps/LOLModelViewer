import assert from 'node:assert/strict';
import test from 'node:test';
import { folderFromFiles } from '../src/core/catalog.js';
import { readClientInfo } from '../src/core/client-info.js';

async function root(files, name = 'LoL') {
  return folderFromFiles(Object.entries(files).map(([path, value]) => Object.assign(new Blob([value]), {
    webkitRelativePath: `${name}/${path}`,
  })));
}
const version = (channel) => JSON.stringify({ version: `16.23.1234567+branch.releases-16-23.${channel}` });

test('reads Tencent release and version through a directory file list', async () => {
  const info = await readClientInfo(await root({
    'GAME/code-metadata.json': version('code.publictencent'),
    'LeagueClient/system.yaml': 'default_region: TENCENT',
  }));
  assert.equal(info.kind, 'cn');
  assert.deepEqual({
    platform: info.platform, version: info.version, build: info.build,
    branch: info.branch, channel: info.channel, source: info.source,
  }, {
    platform: 'TENCENT', version: '16.23', build: '1234567',
    branch: 'releases-16-23', channel: 'code.publictencent', source: 'Game/code-metadata.json',
  });
});

test('identifies international Taiwan installations regardless of Chinese assets', async () => {
  const info = await readClientInfo(await root({
    'Game/code-metadata.json': version('code.public'),
    'system.yaml': 'default_region: "TW2" # Taiwan\r\n',
    'Game/DATA/FINAL/Champions/Ahri.zh_cn.wad.client': '',
  }));
  assert.equal(info.kind, 'global');
  assert.equal(info.platform, 'TW2');
});

test('uses content version as fallback without guessing a region', async () => {
  const info = await readClientInfo(await root({
    'code-metadata.json': 'invalid',
    'content-metadata.json': version('content.release'),
  }, 'Game'));
  assert.equal(info.kind, 'unknown');
  assert.equal(info.version, '16.23');
});

test('champion-only directories do not infer a client from localized archives', async () => {
  const info = await readClientInfo(await root({ 'Ahri.zh_cn.wad.client': '' }, 'Champions'));
  assert.equal(info.kind, 'unknown');
  assert.equal(info.platform, undefined);
  assert.equal(info.version, undefined);
});
