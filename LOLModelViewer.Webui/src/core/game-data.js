import { formatMessage, message } from '../i18n.js';
import { localFileSource, Wad } from './wad.js';

const prefix = 'plugins/rcp-be-lol-game-data/global/';
const decoder = new TextDecoder();
export const englishLocales = ['en_us', 'default'];

export function gameDataPath(path) {
  return typeof path === 'string' && path.startsWith('/lol-game-data/assets/')
    ? path.slice('/lol-game-data/assets/'.length) : null;
}

export function openGameData(files = []) {
  const archives = files.map(({ locale, getFile }) => ({ locale, getFile }));
  async function get(path, locales) {
    if (!path) return null;
    for (const archive of archives) {
      if (locales && !locales.includes(archive.locale)) continue;
      try {
        const wad = await (archive.wad ??= archive.getFile().then((file) => Wad.open(localFileSource(file))));
        const bytes = await wad.get(`${prefix}${archive.locale}/${path}`);
        if (bytes) return { bytes, locale: archive.locale };
      } catch (error) { console.warn('本地客户端附加资源读取失败', error); }
    }
    return null;
  }
  async function jsonEntry(path, locales) {
    const entry = await get(path, locales);
    return entry && { locale: entry.locale, value: JSON.parse(decoder.decode(entry.bytes)) };
  }
  async function image(path, maxBytes) {
    const entry = await get(gameDataPath(path));
    if (!entry || entry.bytes.length > maxBytes) return null;
    const { bytes } = entry;
    const type = bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg'
      : bytes[0] === 0x89 && bytes[1] === 0x50 ? 'image/png'
      : decoder.decode(bytes.subarray(8, 12)) === 'WEBP' ? 'image/webp' : null;
    return type ? new Blob([bytes], { type }) : null;
  }
  return {
    jsonEntry,
    async json(path, locales) { return (await jsonEntry(path, locales))?.value ?? null; },
    portrait(path) {
      if (!/^\/lol-game-data\/assets\/v1\/champion-icons\/\d+\.(png|jpe?g|webp)$/i.test(path)) return null;
      return image(path, 256 * 1024);
    },
    async splash(skin) {
      for (const path of [skin?.uncenteredSplashPath, skin?.splashPath, skin?.tilePath]) {
        const blob = await image(path, Infinity);
        if (blob) return blob;
      }
      return null;
    },
  };
}

export const bilingual = (...values) => [...new Set(values.filter(Boolean))].join(' / ');

export function championNames(archiveName, local, english, fallback) {
  const { row, locale } = local ?? {};
  // 简体客户端的摘要把称号放在 name，繁体和英文则放在 description。
  const name = (locale === 'zh_cn' ? row.description : locale === 'zh_tw' ? row.name : fallback) || '';
  const title = (locale === 'zh_cn' ? row.name : locale === 'zh_tw' ? row.description : '') || '';
  const englishRow = english ?? (englishLocales.includes(locale) ? row : null);
  return {
    name: bilingual(name, englishRow?.name || archiveName),
    title: bilingual(title, englishRow?.description),
  };
}

function indexSkins(champion) {
  const skins = new Map();
  const add = (skin) => {
    if (Number.isInteger(skin?.id)) skins.set(skin.id, skin);
    if (Array.isArray(skin?.chromas)) skin.chromas.forEach(add);
  };
  if (Array.isArray(champion?.skins)) champion.skins.forEach(add);
  return skins;
}

export function skinOptions(champion, ids, englishChampion) {
  const skins = indexSkins(champion), englishSkins = indexSkins(englishChampion);
  return ids.map((id) => {
    const skin = skins.get(champion?.id * 1000 + id);
    const english = englishSkins.get(englishChampion?.id * 1000 + id);
    const labelMessage = id === 0 ? message(english ? 'web.defaultSkinEn' : 'web.defaultSkin')
      : bilingual(skin?.name, english?.name) || message('web.skinNumber', { id: String(id).padStart(2, '0') });
    return { id, skin: skin ?? english, label: formatMessage(labelMessage), labelMessage };
  });
}
