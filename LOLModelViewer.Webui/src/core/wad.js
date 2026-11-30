import xxhash from 'xxhash-wasm';
import { decompress } from 'fzstd';

const HEADER_SIZE = 272;
const ENTRY_SIZE = 32;
const MAX_CHUNK = 96 * 1024 * 1024;
const LIMIT_ENTRIES = 250_000;
const utf8 = new TextDecoder();
let hashModule;

export const viewOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
export const normalize = (path) => path.toLowerCase().replaceAll('\\', '/');
export const pathHasher = async () => {
  const { h64 } = await (hashModule ??= xxhash());
  return (path) => h64(normalize(path));
};

function decodeZstd(bytes, expected) {
  const view = viewOf(bytes);
  if (bytes.length < 6 || view.getUint32(0, true) !== 0xfd2fb528) throw new Error('无效的 Zstd 帧');
  const descriptor = bytes[4];
  const single = Boolean(descriptor & 32);
  const sizeFlag = descriptor >> 6;
  let offset = 5;
  if (!single) {
    const windowByte = bytes[offset++];
    const base = 2 ** (10 + (windowByte >> 3));
    if (base + (base / 8) * (windowByte & 7) > MAX_CHUNK) throw new Error('Zstd 窗口过大');
  }
  offset += [0, 1, 2, 4][descriptor & 3];
  const sizeBytes = [single ? 1 : 0, 2, 4, 8][sizeFlag];
  if (offset + sizeBytes > bytes.length) throw new Error('Zstd 文件头截断');
  if (sizeBytes) {
    const size = sizeBytes === 1 ? bytes[offset] : sizeBytes === 2 ? view.getUint16(offset, true) + 256
      : sizeBytes === 4 ? view.getUint32(offset, true) : Number(view.getBigUint64(offset, true));
    if (size !== expected) throw new Error('Zstd 帧大小与目录不符');
  }
  const out = decompress(bytes);
  if (out.length !== expected) throw new Error('WAD 解压大小不符');
  return out;
}

export class Wad {
  static async open({ name, size, read }) {
    const header = await read(0, HEADER_SIZE);
    if (header.length !== HEADER_SIZE || header[0] !== 0x52 || header[1] !== 0x57 || header[2] !== 3 || header[3] > 4) {
      throw new Error('不是受支持的 WAD 3.0–3.4 包');
    }
    const count = viewOf(header).getUint32(268, true);
    if (!count || count > LIMIT_ENTRIES || HEADER_SIZE + count * ENTRY_SIZE > size) throw new Error('WAD 目录越界');
    const toc = await read(HEADER_SIZE, count * ENTRY_SIZE);
    if (toc.length !== count * ENTRY_SIZE) throw new Error('WAD 目录截断');
    const entries = new Map();
    const v = viewOf(toc);
    for (let i = 0; i < toc.length; i += ENTRY_SIZE) {
      const flags = toc[i + 20];
      const hash = v.getBigUint64(i, true);
      entries.set(hash, {
        hash, offset: v.getUint32(i + 8, true), packed: v.getUint32(i + 12, true), size: v.getUint32(i + 16, true),
        type: flags & 15, count: flags >> 4, first: v.getUint16(i + 22, true) + (header[3] >= 4 ? toc[i + 21] * 65536 : 0),
      });
    }
    const wad = new Wad({ name, size, read, entries, version: `3.${header[3]}`, hash: await pathHasher() });
    const tocPath = `data/final/champions/${name.replace(/\.client$/i, '')}.subchunktoc`;
    const subchunk = wad.entry(tocPath);
    if (subchunk && subchunk.type !== 4) wad.subchunks = await wad.readEntry(subchunk);
    return wad;
  }

  constructor(options) { Object.assign(this, options); }
  entry(path) { return this.entries.get(typeof path === 'bigint' ? path : this.hash(path)); }
  async get(path) {
    const entry = this.entry(path);
    return entry ? this.readEntry(entry) : null;
  }

  async readEntry(entry, hops = 0) {
    if (hops > 4 || entry.packed > MAX_CHUNK || entry.size > MAX_CHUNK || entry.offset + entry.packed > this.size) {
      throw new Error('WAD 数据块越界或过大');
    }
    const bytes = await this.read(entry.offset, entry.packed);
    if (bytes.length !== entry.packed) throw new Error('WAD 数据块截断');
    if (entry.type === 0 && bytes.length === entry.size) return bytes;
    if (entry.type === 2) {
      if (bytes.length < 4) throw new Error('WAD 重定向截断');
      const length = viewOf(bytes).getUint32(0, true);
      const target = length <= bytes.length - 4 && this.entry(utf8.decode(bytes.subarray(4, 4 + length)).replace(/\0+$/, ''));
      if (!target) throw new Error('所需资源不在当前英雄包');
      return this.readEntry(target, hops + 1);
    }
    if (entry.type === 3) return decodeZstd(bytes, entry.size);
    if (entry.type === 4) {
      if (!this.subchunks) return decodeZstd(bytes, entry.size);
      const table = viewOf(this.subchunks);
      if (!entry.count || (entry.first + entry.count) * 16 > table.byteLength) throw new Error('WAD 子块索引越界');
      const out = new Uint8Array(entry.size);
      let input = 0, output = 0;
      for (let i = entry.first; i < entry.first + entry.count; i++) {
        const packed = table.getUint32(i * 16, true), size = table.getUint32(i * 16 + 4, true);
        if (input + packed > bytes.length || output + size > out.length) throw new Error('WAD 子块大小越界');
        const chunk = bytes.subarray(input, input + packed);
        out.set(packed === size ? chunk : decodeZstd(chunk, size), output);
        input += packed;
        output += size;
      }
      if (input !== bytes.length || output !== out.length) throw new Error('WAD 子块总大小不符');
      return out;
    }
    throw new Error(`暂不支持的 WAD 压缩类型 ${entry.type}`);
  }
}

export function localFileSource(file) {
  return {
    name: file.name, size: file.size,
    read: async (offset, length) => new Uint8Array(await file.slice(offset, offset + length).arrayBuffer()),
  };
}

export function skinBinPath(champion, id) {
  return `data/characters/${champion}/skins/skin${id}.bin`;
}

export function listSkins(wad, champion) {
  const skins = [];
  for (let id = 0; id < 4096; id++) if (wad.entry(skinBinPath(champion, id))) skins.push(id);
  return skins;
}
