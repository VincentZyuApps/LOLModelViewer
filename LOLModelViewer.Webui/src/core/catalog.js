import { LocalizedError } from '../i18n.js';
import { yieldToPaint } from '../progress.js';
import { isClientMetadata } from './client-info.js';

const baseArchive = /^([a-z\d_]+)\.wad\.client$/i;
const regionArchive = /^[a-z\d_]+\.([a-z]{2}_[a-z]{2})\.wad\.client$/i;
const sources = [['Game', 'DATA', 'FINAL', 'Champions'], ['DATA', 'FINAL', 'Champions'], ['FINAL', 'Champions'], ['Champions'], []];
export const gameDataDirectories = [
  ['LeagueClient', 'Plugins', 'rcp-be-lol-game-data'],
  ['Plugins', 'rcp-be-lol-game-data'],
];
export const gameDataArchives = [
  ['zh_CN-assets.wad', 'zh_cn'], ['zh_TW-assets.wad', 'zh_tw'], ['en_US-assets.wad', 'en_us'],
  ['default-assets2.wad', 'default'], ['default-assets.wad', 'default'],
];

async function findGameData(root) {
  for (const parts of gameDataDirectories) {
    try {
      let dir = root;
      for (const part of parts) dir = await dir.getDirectoryHandle(part);
      const files = [];
      for (const [name, locale] of gameDataArchives) {
        try {
          const handle = await dir.getFileHandle(name);
          files.push({ locale, getFile: () => handle.getFile() });
        } catch (e) {
          if (e.name !== 'NotFoundError' && e.name !== 'TypeMismatchError') throw e;
        }
      }
      if (files.length) return files;
    } catch (e) {
      if (e.name !== 'NotFoundError' && e.name !== 'TypeMismatchError') throw e;
    }
  }
  return [];
}

export function toArchive(name) {
  return baseArchive.exec(name)?.[1] ?? null;
}

// 整理大目录时每隔一批让出一帧并回报进度，避免主线程长时间无响应。
const ARRANGE_CHUNK = 400;

export async function folderFromFiles(files, onProgress) {
  const root = { kind: 'directory', children: new Map() };
  let done = 0;
  for (const file of files) {
    done++;
    if (onProgress && done % ARRANGE_CHUNK === 0) {
      onProgress(done, files.length);
      await yieldToPaint();
    }
    const [name, ...parts] = file.webkitRelativePath.split('/');
    if (!name || !parts.length) continue;
    root.name = name;
    const filename = parts.pop();
    if (!filename.toLowerCase().endsWith('.wad.client')
      && !gameDataArchives.some(([archive]) => archive.toLowerCase() === filename.toLowerCase())
      && !isClientMetadata([...parts, filename].join('/'))) continue;
    let dir = root;
    for (const part of parts) {
      const key = part.toLowerCase();
      if (!dir.children.has(key)) dir.children.set(key, { kind: 'directory', name: part, children: new Map() });
      dir = dir.children.get(key);
    }
    dir.children.set(filename.toLowerCase(), { kind: 'file', name: filename, getFile: async () => file });
  }
  function handle(dir) {
    function find(name, kind) {
      const entry = dir.children.get(name.toLowerCase());
      if (entry?.kind !== kind) throw new DOMException(name, 'NotFoundError');
      return entry;
    }
    return {
      name: dir.name,
      async getDirectoryHandle(name) { return handle(find(name, 'directory')); },
      async getFileHandle(name) { return find(name, 'file'); },
      async *entries() { for (const entry of dir.children.values()) yield [entry.name, entry]; },
    };
  }
  if (!root.name) throw new LocalizedError('web.errNoFolder');
  onProgress?.(files.length, files.length);
  return handle(root);
}

// 扫描目录时每隔一批让出一帧并回报已扫描数量（目录条目数在遍历前未知）。
const SCAN_CHUNK = 200;

export async function scanFolder(root, onProgress) {
  for (const pattern of sources) {
    if (!pattern.length && root.name.toLowerCase() !== 'champions') continue;
    let directory = root;
    try {
      for (const part of pattern) directory = await directory.getDirectoryHandle(part);
    } catch (e) {
      if (e.name === 'NotFoundError' || e.name === 'TypeMismatchError') continue;
      throw e;
    }
    const entries = [];
    const locales = new Set();
    let scanned = 0;
    for await (const [filename, handle] of directory.entries()) {
      scanned++;
      if (onProgress && scanned % SCAN_CHUNK === 0) {
        onProgress(scanned);
        await yieldToPaint();
      }
      if (handle.kind !== 'file') continue;
      const name = toArchive(filename);
      if (name) entries.push({ name, getFile: () => handle.getFile() });
      const locale = regionArchive.exec(filename)?.[1];
      if (locale) locales.add(locale.toLowerCase());
    }
    if (!entries.length) continue;
    entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    const gameData = await findGameData(root);
    const region = gameData.some((file) => file.locale === 'zh_cn') || locales.has('zh_cn') ? 'simplified'
      : gameData.some((file) => file.locale === 'zh_tw') || locales.has('zh_tw') ? 'traditional' : null;
    return { entries, region, gameData };
  }
  throw new LocalizedError('web.errNoChampions');
}
