import { field, fnv, parseBin } from './bin.js';
import { parseSkn } from './skn.js';
import { normalize, skinBinPath } from './wad.js';

const SKIN_TYPE = fnv('SkinCharacterDataProperties');
const isAsset = (value) => (typeof value === 'string' && value.length > 0) || typeof value === 'bigint';
const describe = (value) => typeof value === 'bigint' ? `0x${value.toString(16)}` : value;

function diffuseFrom(material) {
  const samplers = field(material, 'samplerValues');
  if (!Array.isArray(samplers)) return undefined;
  const matches = samplers.filter((s) => isAsset(field(s, 'texturePath', 'texture')));
  const samplerName = (s) => String(field(s, 'textureName', 'samplerName') ?? '').toLowerCase();
  const sampler = matches.find((s) => /^(diffuse([_ ]?texture)?|albedo|base[_ ]?color)([_ ]?map)?$/.test(samplerName(s)))
    ?? matches.find((s) => /diffuse|albedo|base.?color/.test(samplerName(s)));
  return field(sampler, 'texturePath', 'texture');
}

export async function loadSkin(wad, champion, id) {
  const configPath = skinBinPath(champion, id);
  const file = await wad.get(configPath);
  if (!file) throw new Error(`未找到 skin${id}.bin`);
  const targetKey = fnv(`Characters/${champion}/Skins/Skin${id}`);
  const { objects, dependencies } = parseBin(file, (type) => type === SKIN_TYPE);
  const definition = objects.find((o) => o.key === targetKey) ?? (objects.length === 1 ? objects[0] : null);
  const skin = field(definition, 'skinMeshProperties', 'mSkinMeshProperties');
  const meshRef = field(skin, 'simpleSkin');
  if (!isAsset(meshRef)) throw new Error(`skin${id} 没有可读取的 SKN 网格引用`);
  const rawMesh = await wad.get(meshRef);
  if (!rawMesh) throw new Error('模型不在当前英雄包中');
  const mesh = parseSkn(rawMesh);
  const warnings = [];
  const hide = field(skin, 'initialSubmeshToHide');
  const hidden = new Set(typeof hide === 'string' ? hide.toLowerCase().split(/[\s,;]+/) : []);
  const overrides = new Map();
  for (const override of field(skin, 'materialOverride') ?? []) {
    const submesh = field(override, 'submesh');
    if (typeof submesh === 'string') overrides.set(submesh.toLowerCase(), override);
  }
  const base = field(skin, 'texture', 'textureName');
  const baseMaterial = field(skin, 'material');
  const materialLinks = new Set();
  if (!isAsset(base) && typeof baseMaterial === 'number' && baseMaterial) materialLinks.add(baseMaterial);
  for (const range of mesh.ranges) {
    const override = overrides.get(range.name.toLowerCase());
    const link = field(override, 'material');
    if (!hidden.has(range.name.toLowerCase()) && typeof link === 'number' && link && !isAsset(field(override, 'texture'))) materialLinks.add(link);
  }
  const resolved = new Map();
  const materialSources = [configPath, ...dependencies.filter((path) => /\.bin$/i.test(path) && wad.entry(path)).slice(0, 32)];
  for (const path of materialSources) {
    if (!materialLinks.size) break;
    try {
      const data = path === configPath ? file : await wad.get(path);
      const { objects: materials } = parseBin(data, (_, key) => materialLinks.has(key));
      for (const material of materials) {
        resolved.set(material.key, diffuseFrom(material));
        materialLinks.delete(material.key);
      }
    } catch { /* unsupported linked material falls back to the skin diffuse */ }
  }

  const defaultTexture = isAsset(base) ? base : resolved.get(baseMaterial);
  const textures = [];
  const textureIds = new Map();
  async function textureIndex(ref) {
    if (!isAsset(ref)) return -1;
    const key = typeof ref === 'string' ? normalize(ref) : ref;
    if (textureIds.has(key)) return textureIds.get(key);
    let index = -1;
    try {
      if (textures.length >= 12) throw new Error('超过单模型贴图数量上限');
      let raw = await wad.get(ref);
      if (!raw && typeof ref === 'string' && /\.dds$/i.test(ref)) raw = await wad.get(ref.replace(/\.dds$/i, '.tex'));
      if (!raw) throw new Error('当前英雄包中没有此贴图');
      index = textures.length;
      // Give each transfer its own ArrayBuffer, even if backed by a Node Buffer in probes.
      textures.push({ label: describe(ref), bytes: Uint8Array.from(raw) });
    } catch (e) { warnings.push(`${describe(ref)}：${e.message}`); }
    textureIds.set(key, index);
    return index;
  }

  const parts = [];
  for (const r of mesh.ranges) {
    const name = r.name.toLowerCase();
    const invisible = hidden.has(name);
    const override = overrides.get(name);
    const direct = field(override, 'texture');
    const materialLink = field(override, 'material');
    const linked = resolved.get(materialLink);
    if (!invisible && materialLink && !isAsset(direct) && !isAsset(linked)) warnings.push(`${r.name}：材质未解析，使用默认贴图`);
    const preferred = (isAsset(direct) && direct) || linked;
    let texture = invisible ? -1 : await textureIndex(preferred || defaultTexture);
    if (!invisible && texture < 0 && preferred && preferred !== defaultTexture) texture = await textureIndex(defaultTexture);
    parts.push({ ...r, hidden: invisible, texture });
  }
  if (!parts.some((p) => !p.hidden && p.texture >= 0)) warnings.push('没有可用的颜色贴图，可切换白模或线框');
  return { ...mesh, parts, textures, warnings, configPath, meshLabel: describe(meshRef), meshSize: rawMesh.byteLength };
}
