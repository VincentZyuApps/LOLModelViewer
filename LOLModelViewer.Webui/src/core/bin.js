import { viewOf } from './wad.js';

const decoder = new TextDecoder();
export const fnv = (name) => {
  let hash = 2166136261;
  for (const char of name.toLowerCase()) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
};
export const field = (obj, ...names) => {
  for (const name of names) {
    const value = obj?.fields.get(fnv(name));
    if (value !== undefined) return value;
  }
};

class Reader {
  constructor(bytes) { this.bytes = bytes; this.view = viewOf(bytes); this.offset = 0; }
  take(size) {
    if (this.offset + size > this.bytes.length) throw new Error('BIN 数据越界');
    const start = this.offset;
    this.offset += size;
    return start;
  }
  u8() { return this.view.getUint8(this.take(1)); }
  u16() { return this.view.getUint16(this.take(2), true); }
  u32() { return this.view.getUint32(this.take(4), true); }
  u64() { return this.view.getBigUint64(this.take(8), true); }
  f32() { return this.view.getFloat32(this.take(4), true); }
  text(size) { const start = this.take(size); return decoder.decode(this.bytes.subarray(start, start + size)); }
  string() { return this.text(this.u16()); }
  section() {
    const size = this.u32(), start = this.take(size);
    return new Reader(this.bytes.subarray(start, start + size));
  }
  count() {
    const size = this.u32();
    if (size > 100_000) throw new Error('BIN 条目过多');
    return size;
  }
}

function readFields(r, type, depth) {
  const fields = new Map();
  const count = r.u16();
  for (let i = 0; i < count; i++) {
    const key = r.u32(), kind = r.u8();
    fields.set(key, readValue(r, kind, depth, type));
  }
  return { type, fields };
}

function readValue(r, type, depth, owner) {
  if (depth > 32) throw new Error('BIN 嵌套过深');
  switch (type) {
    case 0: r.take(6); return null;
    case 1: case 2: case 3: case 0x87: return r.u8();
    case 4: case 5: return r.u16();
    case 6: case 7: case 0x84: return r.u32();
    case 8: case 9: case 18: return r.u64();
    case 10: return r.f32();
    case 11: case 12: case 13: case 14: case 15: r.take([8, 12, 16, 64, 4][type - 11]); return null;
    case 16: return r.string();
    case 17: return owner === 0xff9d3409 ? r.u64() : r.u32();
    case 0x80: case 0x81: {
      const elem = r.u8(), sub = r.section(), count = sub.count();
      return Array.from({ length: count }, () => readValue(sub, elem, depth + 1));
    }
    case 0x82: case 0x83: {
      const cls = r.u32();
      return !cls && type === 0x82 ? null : readFields(r.section(), cls, depth + 1);
    }
    case 0x85: {
      const elem = r.u8();
      return r.u8() ? readValue(r, elem, depth + 1) : null;
    }
    case 0x86: {
      const key = r.u8(), val = r.u8(), sub = r.section(), count = sub.count();
      const map = new Map();
      for (let i = 0; i < count; i++) map.set(readValue(sub, key, depth + 1), readValue(sub, val, depth + 1));
      return map;
    }
    default: throw new Error(`暂不支持 BIN 字段类型 ${type}`);
  }
}

export function parseBin(bytes, wanted = () => true) {
  const r = new Reader(bytes);
  let magic = r.text(4);
  if (magic === 'PTCH') { r.take(8); magic = r.text(4); }
  if (magic !== 'PROP') throw new Error('无效的皮肤属性文件');
  const version = r.u32();
  if (version < 1 || version > 3) throw new Error(`暂不支持 BIN 版本 ${version}`);
  const dependencies = [];
  if (version >= 2) {
    const count = r.count();
    for (let i = 0; i < count; i++) dependencies.push(r.string());
  }
  const types = Array.from({ length: r.count() }, () => r.u32());
  const objects = [];
  for (const type of types) {
    const sub = r.section();
    const key = sub.u32();
    if (wanted(type, key)) objects.push({ key, ...readFields(sub, type, 0) });
  }
  return { dependencies, objects };
}
