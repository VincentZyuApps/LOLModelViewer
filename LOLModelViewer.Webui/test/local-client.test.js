import test from 'node:test';
import assert from 'node:assert/strict';
import { folderFromFiles, scanFolder } from '../src/core/catalog.js';
import { championNames, englishLocales, gameDataPath, openGameData, skinOptions } from '../src/core/game-data.js';
import { pathHasher } from '../src/core/wad.js';

function file(path, bytes = []) {
  const file = new File([Uint8Array.from(bytes)], path.split('/').at(-1));
  Object.defineProperty(file, 'webkitRelativePath', { value: path });
  return file;
}

async function wad(path, entries) {
  const hash = await pathHasher();
  const entriesStart = 272, entrySize = 32;
  let offset = entriesStart + entries.length * entrySize;
  const bytes = new Uint8Array(offset + entries.reduce((n, [, body]) => n + body.length, 0));
  const view = new DataView(bytes.buffer);
  bytes.set([0x52, 0x57, 3, 4]);
  view.setUint32(268, entries.length, true);
  for (const [i, [name, body]] of entries.entries()) {
    const start = entriesStart + i * entrySize;
    view.setBigUint64(start, hash(name), true);
    view.setUint32(start + 8, offset, true);
    view.setUint32(start + 12, body.length, true);
    view.setUint32(start + 16, body.length, true);
    bytes.set(body, offset);
    offset += body.length;
  }
  return file(path, bytes);
}

test('国服目录仅列出基础英雄包，并读取本地语言数据与默认包原画', async () => {
  const plugin = 'LoL/LeagueClient/Plugins/rcp-be-lol-game-data';
  const path = (locale, key) => `plugins/rcp-be-lol-game-data/global/${locale}/${key}`;
  const encode = (value) => new TextEncoder().encode(JSON.stringify(value));
  const summary = [{ id: 86, alias: 'Garen', name: '德玛西亚之力' }];
  const splashPath = 'assets/example.jpg';
  const splash = [0xff, 0xd8, 0xff, 0xd9];
  const portraitPath = 'v1/champion-icons/86.png';
  const portrait = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const root = await folderFromFiles([
    file('LoL/Game/DATA/FINAL/Champions/Garen.wad.client'),
    file('LoL/Game/DATA/FINAL/Champions/Garen.zh_CN.wad.client'),
    await wad(`${plugin}/zh_CN-assets.wad`, [[path('zh_cn', 'v1/champion-summary.json'), encode(summary)]]),
    await wad(`${plugin}/default-assets.wad`, [
      [path('default', splashPath), splash],
      [path('default', portraitPath), portrait],
      [path('default', 'v1/champion-summary.json'), encode([{ id: 86, alias: 'Garen', name: 'Garen' }])],
    ]),
  ]);
  const { entries, region, gameData } = await scanFolder(root);
  assert.deepEqual(entries.map(({ name }) => name), ['Garen']);
  assert.equal(region, 'simplified');
  const data = openGameData(gameData);
  assert.deepEqual(await data.json('v1/champion-summary.json'), summary);
  assert.deepEqual(await data.jsonEntry('v1/champion-summary.json', englishLocales), {
    locale: 'default', value: [{ id: 86, alias: 'Garen', name: 'Garen' }],
  });
  const poster = await data.splash({ splashPath: `/lol-game-data/assets/${splashPath}` });
  assert.equal(poster.type, 'image/jpeg');
  assert.deepEqual(new Uint8Array(await poster.arrayBuffer()), Uint8Array.from(splash));
  assert.equal(await data.splash({ splashPath: 'https://example.test/a.jpg' }), null);
  const icon = await data.portrait(`/lol-game-data/assets/${portraitPath}`);
  assert.equal(icon.type, 'image/png');
  assert.deepEqual(new Uint8Array(await icon.arrayBuffer()), Uint8Array.from(portrait));
  assert.equal(await data.portrait('/lol-game-data/assets/v1/champion-icons/999.png'), null);
  assert.equal(await data.portrait(`https://example.test/${portraitPath}`), null);
});

test('皮肤菜单按实际网格包编号生成，并支持炫彩及缺失元数据', () => {
  const skins = [{ id: 86000, name: '盖伦' }, { id: 86001, name: '皮肤甲', chromas: [{ id: 86003, name: '炫彩' }] }];
  assert.deepEqual(skinOptions({ id: 86, skins }, [0, 1, 3, 7]).map(({ label }) => label), ['默认造型', '皮肤甲', '炫彩', '皮肤 07']);
  assert.equal(gameDataPath('/lol-game-data/assets/ASSETS/example.jpg'), 'ASSETS/example.jpg');
});

test('中英文称号按简体和繁体各自的摘要字段读取', () => {
  const english = { name: 'Hecarim', description: 'the Shadow of War' };
  assert.deepEqual(championNames('Hecarim', { locale: 'zh_cn', row: { name: '战争之影', description: '赫卡里姆' } }, english), {
    name: '赫卡里姆 / Hecarim', title: '战争之影 / the Shadow of War',
  });
  assert.deepEqual(championNames('Hecarim', { locale: 'zh_tw', row: { name: '赫克林', description: '戰爭之影' } }, english), {
    name: '赫克林 / Hecarim', title: '戰爭之影 / the Shadow of War',
  });
  assert.deepEqual(championNames('Hecarim', null, english), {
    name: 'Hecarim', title: 'the Shadow of War',
  });
});

test('皮肤和炫彩按编号合并英文，而不是按下拉菜单顺序', () => {
  const local = { id: 120, skins: [{ id: 120001, name: '血石骑士 赫卡里姆' }] };
  const english = { id: 120, skins: [
    { id: 120008, chromas: [{ id: 120009, name: 'High Noon Hecarim (Obsidian)' }] },
    { id: 120001, name: 'Blood Knight Hecarim' },
  ] };
  assert.deepEqual(skinOptions(local, [1, 9, 12], english).map(({ label }) => label),
    ['血石骑士 赫卡里姆 / Blood Knight Hecarim', 'High Noon Hecarim (Obsidian)', '皮肤 12']);
});
