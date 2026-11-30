import { initialize, decode_bc1, decode_bc3, decode_bc5, decode_bc7 } from 'texture2ddecoder-wasm';
import { viewOf } from './wad.js';

const MAX_SIDE = 4096;
const codecs = { bc1: [8, decode_bc1], bc3: [16, decode_bc3], bc5: [16, decode_bc5], bc7: [16, decode_bc7] };
let initialized;

export function parseTexture(bytes) {
  if (bytes.length < 12) throw new Error('贴图头截断');
  const v = viewOf(bytes), magic = v.getUint32(0, true);
  let width, height, format, start, fromEnd = false;
  if (magic === 0x00584554) {
    width = v.getUint16(4, true); height = v.getUint16(6, true);
    format = ({ 10: 'bc1', 11: 'bc1', 12: 'bc3', 13: 'bc7', 14: 'bc5', 20: 'bgra' })[bytes[9]];
    if (bytes[10] !== 0) throw new Error('不是 2D TEX 贴图');
    start = 12; fromEnd = true;
    if (!format) throw new Error(`暂不支持 TEX 格式 ${bytes[9]}`);
  } else if (magic === 0x20534444) {
    if (bytes.length < 128 || v.getUint32(4, true) !== 124 || v.getUint32(76, true) !== 32 || (v.getUint32(112, true) & 0x200200)) {
      throw new Error('不是受支持的 2D DDS 贴图');
    }
    width = v.getUint32(16, true); height = v.getUint32(12, true);
    const fourCC = String.fromCharCode(...bytes.subarray(84, 88));
    start = 128;
    format = ({ DXT1: 'bc1', DXT5: 'bc3', ATI2: 'bc5', BC5U: 'bc5' })[fourCC];
    if (fourCC === 'DX10') {
      if (bytes.length < 148 || v.getUint32(132, true) !== 3 || v.getUint32(140, true) !== 1 || (v.getUint32(136, true) & 4)) {
        throw new Error('不是受支持的 2D DDS DX10 贴图');
      }
      const dxgi = v.getUint32(128, true);
      format = ({ 28: 'rgba', 29: 'rgba', 71: 'bc1', 72: 'bc1', 77: 'bc3', 78: 'bc3', 83: 'bc5', 87: 'bgra', 91: 'bgra', 98: 'bc7', 99: 'bc7' })[dxgi];
      start = 148;
    }
    if (!format) throw new Error(`暂不支持 DDS 格式 ${fourCC.replace(/\0/g, '')}`);
  } else { throw new Error('未知贴图文件格式'); }

  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE) throw new Error('贴图尺寸不受支持');
  const size = codecs[format] ? Math.ceil(width / 4) * Math.ceil(height / 4) * codecs[format][0] : width * height * 4;
  const offset = fromEnd ? bytes.length - size : start;
  if (offset < start || offset + size > bytes.length) throw new Error('贴图像素截断');
  return { width, height, format, data: bytes.subarray(offset, offset + size) };
}

export async function decodeTexture(bytes, wasmPath, yieldTo) {
  const { width, height, format, data } = parseTexture(bytes);
  if (format === 'rgba') return { width, height, rgba: Uint8Array.from(data) };
  let rgba;
  if (format === 'bgra') rgba = Uint8Array.from(data);
  else {
    await (initialized ??= initialize(wasmPath ? { wasmPath } : undefined).catch((e) => { initialized = undefined; throw e; }));
    rgba = await codecs[format][1](data, width, height);
  }
  if (!rgba || rgba.length !== width * height * 4) throw new Error('贴图解码失败');
  await swapChannels(rgba, yieldTo);
  return { width, height, rgba };
}

// WASM 输出 BGRA，这里就地交换 R/B 通道。用 32 位整字交换（依赖小端序）比逐像素解构快一个量级，
// 再按时间切片让出一帧，避免整张图解码期间界面长时间无响应。
const SWAP_SLICE_MS = 16;
async function swapChannels(rgba, yieldTo) {
  if (rgba.byteOffset % 4 !== 0) {
    for (let i = 0; i < rgba.length; i += 4) { const t = rgba[i]; rgba[i] = rgba[i + 2]; rgba[i + 2] = t; }
    return;
  }
  const u32 = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.length >>> 2);
  let slice = yieldTo ? performance.now() + SWAP_SLICE_MS : Infinity;
  for (let i = 0; i < u32.length; i++) {
    const v = u32[i];
    u32[i] = (v & 0xff00ff00) | ((v & 0xff) << 16) | ((v >>> 16) & 0xff);
    if (performance.now() > slice) { await yieldTo(); slice = performance.now() + SWAP_SLICE_MS; }
  }
}
