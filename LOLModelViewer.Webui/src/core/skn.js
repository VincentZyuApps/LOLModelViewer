import { viewOf } from './wad.js';

const decoder = new TextDecoder();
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
  if (major === 4) take(4);
  const indexCount = u32(), vertexCount = u32();
  if (!indexCount || indexCount % 3 || !vertexCount || vertexCount > 65536 || indexCount > 4_000_000) throw new Error('SKN 顶点或三角形数量不受支持');
  if (major === 0) ranges.push({ name: 'Base', vertexStart: 0, vertexCount, indexStart: 0, indexCount });
  let stride = 52;
  if (major === 4) {
    stride = u32();
    const type = u32();
    if (stride !== [52, 56, 72][type]) throw new Error(`暂不支持 SKN 顶点布局 ${type}/${stride}`);
    take(40); // bounding box and sphere
  }
  const indicesOffset = take(indexCount * 2);
  const verticesOffset = take(vertexCount * stride);
  const indices = new Uint16Array(indexCount);
  for (let i = 0; i < indexCount; i++) {
    indices[i] = v.getUint16(indicesOffset + i * 2, true);
    if (indices[i] >= vertexCount) throw new Error('SKN 三角形索引越界');
  }
  const position = new Float32Array(vertexCount * 3), normal = new Float32Array(vertexCount * 3), uv = new Float32Array(vertexCount * 2);
  for (let i = 0; i < vertexCount; i++) {
    const offset = verticesOffset + i * stride;
    for (let axis = 0; axis < 3; axis++) {
      position[i * 3 + axis] = v.getFloat32(offset + axis * 4, true);
      normal[i * 3 + axis] = v.getFloat32(offset + 32 + axis * 4, true);
    }
    uv[i * 2] = v.getFloat32(offset + 44, true);
    uv[i * 2 + 1] = v.getFloat32(offset + 48, true);
  }
  for (const values of [position, normal, uv]) {
    if (values.some((n) => !Number.isFinite(n))) throw new Error('SKN 包含非有限顶点数据');
  }
  for (const r of ranges) {
    if (r.vertexStart + r.vertexCount > vertexCount || r.indexStart + r.indexCount > indexCount || r.indexCount % 3) {
      throw new Error('SKN 子网格范围越界');
    }
  }
  return { position, normal, uv, indices, ranges, sknVersion: `${major}.${minor}` };
}
