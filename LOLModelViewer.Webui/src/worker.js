import { Wad, listSkins, localFileSource } from './core/wad.js';
import { loadSkin } from './core/models.js';

let opened;
let latest = 0;
self.onmessage = async ({ data }) => {
  const { request, source, file, champion, skin } = data;
  latest = request;
  try {
    if (!opened || opened.source !== source || opened.name !== file.name || opened.size !== file.size || opened.modified !== file.lastModified) {
      opened = { source, name: file.name, size: file.size, modified: file.lastModified, wad: Wad.open(localFileSource(file)) };
    }
    const current = opened;
    const wad = await current.wad.catch((e) => { if (opened === current) opened = null; throw e; });
    if (request !== latest) return;
    if (skin === undefined) {
      self.postMessage({ request, skins: listSkins(wad, champion), version: wad.version });
      return;
    }
    const model = await loadSkin(wad, champion, skin);
    if (request !== latest) return;
    const transfers = [model.position, model.normal, model.uv, model.indices, ...model.textures.map((t) => t.bytes)].map((data) => data.buffer);
    self.postMessage({ request, model }, transfers);
  } catch (e) { if (request === latest) self.postMessage({ request, error: e.message }); }
};
