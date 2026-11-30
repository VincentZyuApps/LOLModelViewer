import { viewOf } from './wad.js';

const decoder = new TextDecoder();
const DIRECT_BLEND_INDICES = 1;
const LOCAL_INDICES = 2;

export function parseSkn(bytes) {
  const v = viewOf(bytes);
  let p = 0;
  const take = (n) => {
    if (p + n > bytes.length) throw new Error('SKN 模型截断');
    const start = p; p += n; return start;
  };
  const u16 = () => v.getUint16(take(2), true);
  const u32 = () => v.getUint32(take(4), true);
  if (u32() !== 0x00112233) throw new Error('无效的 SKN 模型');
  const major = u16(), minor = u16();
  if (![0, 2, 4].includes(major) || minor > 1) throw new Error(`暂不支持 SKN ${major}.${minor}`);
  const ranges = [];
  if (major !== 0) {
    const n = u32();
    if (n < 1 || n > 512) throw new Error('SKN 子网格数量不受支持');
    for (let i = 0; i < n; i++) {
      const start = take(64);
      const name = decoder.decode(bytes.subarray(start, start + 64)).split('\0')[0];
      const vertexStart = u32(), vertexCount = u32(), indexStart = u32(), indexCount = u32();
      ranges.push({ name, vertexStart, vertexCount, indexStart, indexCount });
    }
  }
  const flags = major === 4 ? u32() : 0;
  if (flags & ~(DIRECT_BLEND_INDICES | LOCAL_INDICES)) throw new Error('SKN 包含不支持的网格标志');
  const localIndices = Boolean(flags & LOCAL_INDICES);
  const indexCount = u32(), vertexCount = u32();
  if (!indexCount || indexCount % 3 || !vertexCount || vertexCount > (localIndices ? 1_000_000 : 65536) || indexCount > 4_000_000) {
    throw new Error('SKN 顶点或三角形数量不受支持');
  }
  if (major === 0) ranges.push({ name: 'Base', vertexStart: 0, vertexCount, indexStart: 0, indexCount });
  let stride = 52;
  if (major === 4) {
    stride = u32();
    const type = u32();
    if (stride !== [52, 56, 72][type]) throw new Error(`暂不支持 SKN 顶点布局 ${type}/${stride}`);
    take(40); // 包围盒和包围球
  }
  // 静态预览不使用蒙皮绑定数据，但它位于索引缓冲之前。
  if (flags & DIRECT_BLEND_INDICES) take(u16());
  const indicesOffset = take(indexCount * 2);
  const verticesOffset = take(vertexCount * stride);
  for (const r of ranges) {
    if (r.vertexStart + r.vertexCount > vertexCount || r.indexStart + r.indexCount > indexCount || r.indexCount % 3
        || (localIndices && (r.vertexCount > 65536 || r.indexStart % 3))) {
      throw new Error('SKN 子网格范围越界');
    }
  }
  const indices = vertexCount > 65536 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
  if (localIndices) {
    let covered = 0;
    for (const r of ranges.filter((r) => r.indexCount).sort((a, b) => a.indexStart - b.indexStart)) {
      if (r.indexStart !== covered) throw new Error('SKN 局部索引范围有重叠或缺口');
      const end = r.indexStart + r.indexCount;
      for (; covered < end; covered++) {
        const index = v.getUint16(indicesOffset + covered * 2, true);
        if (index >= r.vertexCount) throw new Error('SKN 三角形索引越界');
        indices[covered] = r.vertexStart + index;
      }
    }
    if (covered !== indexCount) throw new Error('SKN 局部索引范围有缺口');
  } else {
    for (let i = 0; i < indexCount; i++) {
      indices[i] = v.getUint16(indicesOffset + i * 2, true);
      if (indices[i] >= vertexCount) throw new Error('SKN 三角形索引越界');
    }
  }
  const position = new Float32Array(vertexCount * 3), normal = new Float32Array(vertexCount * 3), uv = new Float32Array(vertexCount * 2);
  const invalidNormals = new Map();
  for (let i = 0; i < vertexCount; i++) {
    const offset = verticesOffset + i * stride;
    for (let axis = 0; axis < 3; axis++) {
      const xyz = v.getFloat32(offset + axis * 4, true);
      if (!Number.isFinite(xyz)) throw new Error('SKN 包含非有限顶点数据');
      position[i * 3 + axis] = xyz;
      normal[i * 3 + axis] = v.getFloat32(offset + 32 + axis * 4, true);
    }
    if (!Number.isFinite(normal[i * 3]) || !Number.isFinite(normal[i * 3 + 1]) || !Number.isFinite(normal[i * 3 + 2])) {
      invalidNormals.set(i, [0, 0, 0]);
    }
    uv[i * 2] = v.getFloat32(offset + 44, true);
    uv[i * 2 + 1] = v.getFloat32(offset + 48, true);
    if (!Number.isFinite(uv[i * 2]) || !Number.isFinite(uv[i * 2 + 1])) throw new Error('SKN 包含非有限顶点数据');
  }
  if (invalidNormals.size) repairNormals(position, normal, indices, invalidNormals);
  return { position, normal, uv, indices, ranges, sknVersion: `${major}.${minor}` };
}

function repairNormals(position, normal, indices, invalid) {
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    const na = invalid.get(a), nb = invalid.get(b), nc = invalid.get(c);
    if (!na && !nb && !nc) continue;
    const p = a * 3, q = b * 3, r = c * 3;
    const ux = position[q] - position[p], uy = position[q + 1] - position[p + 1], uz = position[q + 2] - position[p + 2];
    const vx = position[r] - position[p], vy = position[r + 1] - position[p + 1], vz = position[r + 2] - position[p + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const sum of [na, nb, nc]) {
      if (sum) { sum[0] += x; sum[1] += y; sum[2] += z; }
    }
  }
  for (const [i, [x, y, z]] of invalid) {
    const length = Math.hypot(x, y, z);
    // 没有非退化邻面时无法推导方向，使用有限的默认法线。
    normal.set(length ? [x / length, y / length, z / length] : [0, 1, 0], i * 3);
  }
}
