import { open, readdir } from 'node:fs/promises';
import { join } from 'node:path';

const root = new URL('../../../LOLModelViewer.Webui/', import.meta.url);
await import(new URL('test/yaml-hook.mjs', root));
const { toArchive } = await import(new URL('src/core/catalog.js', root));
const { Wad, listSkins } = await import(new URL('src/core/wad.js', root));
const { loadSkin } = await import(new URL('src/core/models.js', root));
const { parseTexture, decodeTexture } = await import(new URL('src/core/textures.js', root));

const [dir, ...args] = process.argv.slice(2);
const all = args.includes('--all');
const alpha = args.includes('--alpha');
const decode = alpha || args.includes('--decode');
const selectors = args.filter((arg) => !arg.startsWith('--'));
if (!dir || args.some((arg) => arg.startsWith('--') && !['--all', '--decode', '--alpha'].includes(arg)) || (all && (selectors.length || alpha))) {
  console.error('用法：node textures.mjs <Champions 目录> [--all | 英雄:皮肤ID ...] [--decode | --alpha（仅目标模式）]');
  process.exit(2);
}
if (!all && !selectors.length) selectors.push('Evelynn:0', 'Evelynn:66', 'Janna:67', 'Aatrox:0');
const targets = new Set(selectors.map((s) => s.toLowerCase()));
if ([...targets].some((s) => !/^[a-z\d_]+:\d+$/.test(s))) throw new Error('目标应为 英雄:皮肤ID');
const champions = new Set([...targets].map((s) => s.split(':')[0]));
const emit = (row) => console.log(JSON.stringify(row));
const total = { archives: 0, skins: 0, missing: [], unusable: [], partial: [], failed: [], unmatched: [] };
const files = await readdir(dir, { withFileTypes: true });
for (const { name } of files.filter((f) => f.isFile()).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
  const champion = toArchive(name);
  if (!champion || (!all && !champions.has(champion.toLowerCase()))) continue;
  total.archives++;
  try {
    const file = await open(join(dir, name), 'r');
    try {
      const wad = await Wad.open({ name, size: (await file.stat()).size, read: async (offset, length) => {
        const bytes = Buffer.allocUnsafe(length);
        let done = 0;
        while (done < length) {
          const { bytesRead } = await file.read(bytes, done, length - done, offset + done);
          if (!bytesRead) break;
          done += bytesRead;
        }
        return bytes.subarray(0, done);
      } });
      for (const skin of listSkins(wad, champion)) {
        const id = `${champion}:${skin}`;
        if (!all && !targets.delete(id.toLowerCase())) continue;
        total.skins++;
        try {
          const model = await loadSkin(wad, champion, skin);
          const parts = model.parts.filter((p) => !p.hidden && p.indexCount);
          const textures = [];
          for (const { label, bytes } of model.textures) {
            try {
              const { format, width, height } = parseTexture(bytes);
              const decoded = decode ? await decodeTexture(bytes) : null;
              const info = { label, format, width, height };
              if (alpha) {
                let below16 = 0;
                let opaque = 0;
                for (let i = 3; i < decoded.rgba.length; i += 4) {
                  const a = decoded.rgba[i];
                  if (a / 255 < 0.16) below16++;
                  if (a === 255) opaque++;
                }
                info.alpha = { below16Pct: +(100 * below16 / (width * height)).toFixed(2),
                  opaquePct: +(100 * opaque / (width * height)).toFixed(2) };
              }
              textures.push(info);
            } catch (e) { textures.push({ label, error: e.message }); }
          }
          const assigned = parts.filter((p) => p.texture >= 0).length;
          const usable = parts.filter((p) => textures[p.texture] && !textures[p.texture].error).length;
          const state = !assigned ? 'missing' : !usable ? 'unusable' : usable < parts.length ? 'partial' : 'ok';
          if (state !== 'ok') total[state].push(id);
          if (!all || state !== 'ok') emit({ id, state, parts: parts.map(({ name, texture }) => ({ name, texture })), textures, warnings: model.warnings });
        } catch (e) {
          total.failed.push(id);
          emit({ id, error: e.message });
        }
      }
    } finally { await file.close(); }
  } catch (e) {
    total.failed.push(name);
    emit({ archive: name, error: e.message });
  }
}
total.unmatched = [...targets];
emit({ type: 'totals', level: decode ? 'decode' : 'header', ...total });
if (total.failed.length || total.unmatched.length || !total.archives) process.exitCode = 1;
