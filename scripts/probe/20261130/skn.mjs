import { open, readdir } from 'node:fs/promises';
import { join } from 'node:path';

// Reuse the Webui test YAML loader so the production catalog is importable in Node.
await import('../../../LOLModelViewer.Webui/test/yaml-hook.mjs');
const { toArchive } = await import('../../../LOLModelViewer.Webui/src/core/catalog.js');
const { loadSkin } = await import('../../../LOLModelViewer.Webui/src/core/models.js');
const { Wad, listSkins, skinBinPath, viewOf } = await import('../../../LOLModelViewer.Webui/src/core/wad.js');

const defaultTargets = ['Nami:0', 'Nami:1', 'Vayne:0', 'Janna:67', 'Evelynn:66', 'Aatrox:0'];
const usage = '用法: node scripts/probe/20261130/skn.mjs <Champions 目录> [--targets | --all | 英雄[:皮肤ID] ...]\n'
  + '默认 --targets；只写 stdout（逐行 JSON）。失败时退出码 1，参数错误时退出码 2。';

function describe(ref) {
  return typeof ref === 'bigint' ? `0x${ref.toString(16)}` : ref;
}

function readHeader(raw) {
  const v = viewOf(raw);
  const u32 = (offset) => v.getUint32(offset, true);
  const u16 = (offset) => v.getUint16(offset, true);
  if (raw.length < 8 || u32(0) !== 0x00112233) throw new Error('无效的原始 SKN 文件头');
  const major = u16(4), minor = u16(6);
  if (![0, 2, 4].includes(major)) throw new Error(`未知的原始 SKN 版本 ${major}.${minor}`);
  const rangeCount = major ? u32(8) : 0;
  const head = major ? 12 + rangeCount * 80 : 8;
  const countOffset = head + (major === 4 ? 4 : 0);
  const indicesOffset = countOffset + (major === 4 ? 56 : 8);
  if (rangeCount > 512 || indicesOffset > raw.length) throw new Error('原始 SKN 文件头越界');
  const flags = major === 4 ? u32(head) : null;
  const indexCount = u32(countOffset), vertexCount = u32(countOffset + 4);
  const stride = major === 4 ? u32(countOffset + 8) : 52;
  const extraBeforeFooter = raw.length - indicesOffset - indexCount * 2 - vertexCount * stride - 12;
  return { version: `${major}.${minor}`, flags, rangeCount, indexCount, vertexCount, stride, indicesOffset, extraBeforeFooter };
}

function inspectLayout(raw, h, skip, detail) {
  const v = viewOf(raw);
  const indicesOffset = h.indicesOffset + skip;
  const verticesOffset = indicesOffset + h.indexCount * 2;
  const end = verticesOffset + h.vertexCount * h.stride;
  if (skip < 0 || ![52, 56, 72].includes(h.stride) || end > raw.length) return { skip, error: '原始索引或顶点布局越界' };
  const invalid = { position: 0, normal: 0, uv: 0 };
  const badNormals = [];
  const samples = [];
  const fields = [['position', 0, 3], ['normal', 32, 3], ['uv', 44, 2]];
  for (let i = 0, offset = verticesOffset; i < h.vertexCount; i++, offset += h.stride) {
    for (const [field, start, count] of fields) {
      let mask = 0;
      for (let j = 0; j < count; j++) {
        if (!Number.isFinite(v.getFloat32(offset + start + j * 4, true))) mask |= 1 << j;
      }
      if (!mask) continue;
      invalid[field]++;
      if (field === 'normal') badNormals.push(i);
      if (detail && samples.length < 8) {
        const bits = Array.from({ length: count }, (_, j) => `0x${v.getUint32(offset + start + j * 4, true).toString(16).padStart(8, '0')}`);
        samples.push({ field, vertex: i, bits });
      }
    }
  }
  const report = { skip, inferredFooterBytes: raw.length - end, nonFiniteVertices: invalid };
  if (!detail && !badNormals.length) return report;

  // Flags bit 1 means index values are local to each submesh's vertex range.
  const local = Boolean(h.flags & 2);
  const referenced = new Set();
  const badNormalSet = new Set(badNormals);
  let invalidIndices = 0, invalidRanges = 0;
  for (let r = 0; r < (h.rangeCount || 1); r++) {
    const p = 76 + r * 80;
    const vertexStart = h.rangeCount ? v.getUint32(p, true) : 0;
    const vertexCount = h.rangeCount ? v.getUint32(p + 4, true) : h.vertexCount;
    const indexStart = h.rangeCount ? v.getUint32(p + 8, true) : 0;
    const indexCount = h.rangeCount ? v.getUint32(p + 12, true) : h.indexCount;
    if (indexStart + indexCount > h.indexCount || vertexStart + vertexCount > h.vertexCount) {
      invalidRanges++;
      continue;
    }
    for (let i = indexStart; i < indexStart + indexCount; i++) {
      const rawIndex = v.getUint16(indicesOffset + i * 2, true);
      const index = local ? vertexStart + rawIndex : rawIndex;
      if (index < vertexStart || index >= vertexStart + vertexCount) invalidIndices++;
      if (index < h.vertexCount && badNormalSet.has(index)) referenced.add(index);
    }
  }
  return {
    ...report, indexMode: local ? 'local' : 'global', invalidRanges, invalidIndices,
    referencedNonFiniteNormals: referenced.size,
    ...(detail && { referencedNormalSample: badNormals.filter((i) => referenced.has(i)).slice(0, 12), nonFiniteSample: samples }),
  };
}

async function scan(dir, selectors) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile());
  const archives = files.map(({ name }) => ({ filename: name, champion: toArchive(name) }))
    .filter(({ champion }) => champion).sort((a, b) => a.champion.localeCompare(b.champion, 'en'));
  if (!archives.length) throw new Error('没有找到符合生产目录规则的基础英雄 WAD');
  const selected = new Map();
  for (const selector of selectors) {
    const match = /^([a-z\d_]+)(?::(\d+))?$/i.exec(selector);
    if (!match || Number(match[2]) >= 4096) throw new Error(`无效目标: ${selector}`);
    const archive = archives.find(({ champion }) => champion.toLowerCase() === match[1].toLowerCase());
    if (!archive) throw new Error(`未找到英雄基础 WAD: ${match[1]}`);
    if (match[2] === undefined) selected.set(archive, null);
    else if (selected.get(archive) !== null) {
      if (!selected.has(archive)) selected.set(archive, new Set());
      selected.get(archive).add(Number(match[2]));
    }
  }
  const detail = selectors.length > 0;
  const work = detail ? [...selected] : archives.map((archive) => [archive, null]);
  const totals = {
    archives: work.length, excludedAuxWads: files.filter(({ name }) => /\.wad\.client$/i.test(name) && !toArchive(name)).length,
    archiveFailures: 0, emptyArchives: [], skins: 0, passed: 0, failed: 0, rawProbeFailures: 0,
    failuresByStage: {}, flags: {}, maxVertexCount: 0,
    affected: { extraLayout: [], localIndices: [], over65536: [], nonFinitePosition: [], nonFiniteNormal: [], nonFiniteUv: [] },
  };
  const emit = (value) => console.log(JSON.stringify(value));
  for (const [{ filename, champion }, ids] of work) {
    let file;
    try {
      file = await open(join(dir, filename), 'r');
      const wad = await Wad.open({
        name: filename, size: (await file.stat()).size,
        read: async (offset, length) => {
          const buffer = Buffer.allocUnsafe(length);
          let done = 0;
          while (done < length) {
            const { bytesRead } = await file.read(buffer, done, length - done, offset + done);
            if (!bytesRead) break;
            done += bytesRead;
          }
          return buffer.subarray(0, done);
        },
      });
      const skinIds = ids ? [...ids].sort((a, b) => a - b) : listSkins(wad, champion);
      if (!skinIds.length) totals.emptyArchives.push(champion);
      for (const skin of skinIds) {
        const key = `${champion}:${skin}`;
        const row = { type: 'skin', champion, filename, skin };
        let stage = 'bin', raw, skn, error;
        const binPath = skinBinPath(champion, skin);
        totals.skins++;
        try {
          // loadSkin selects the exact production BIN object and calls parseSkn.
          // In full scans only the initial BIN and SKN reads are needed; skip material/texture I/O.
          const result = await loadSkin({
            entry: (path) => detail ? wad.entry(path) : null,
            get: async (path) => {
              if (stage === 'bin' && path === binPath) {
                const bytes = await wad.get(path);
                if (bytes) stage = 'meshRef';
                return bytes;
              }
              if (stage === 'meshRef') {
                stage = 'meshRead';
                row.meshRef = describe(path);
                raw = await wad.get(path);
                if (raw) stage = 'skn/loadSkin';
                return raw;
              }
              return detail ? wad.get(path) : null;
            },
          }, champion, skin);
          totals.passed++;
          if (detail) row.parsed = { vertexCount: result.position.length / 3, indexArray: result.indices.constructor.name, warnings: result.warnings.length };
        } catch (e) {
          error = e.message;
          totals.failed++;
          totals.failuresByStage[stage] = (totals.failuresByStage[stage] ?? 0) + 1;
        }
        if (raw) {
          try {
            skn = readHeader(raw);
            row.raw = skn;
            const { flags, vertexCount, extraBeforeFooter } = skn;
            const flagKey = flags ?? 'legacy';
            totals.flags[flagKey] = (totals.flags[flagKey] ?? 0) + 1;
            totals.maxVertexCount = Math.max(totals.maxVertexCount, vertexCount);
            if (flags & 1) totals.affected.extraLayout.push(key);
            if (flags & 2) totals.affected.localIndices.push(key);
            if (vertexCount > 65536) totals.affected.over65536.push(key);
            // Scratch probes found a 12-byte footer. For flags bit 0, try the
            // length-derived skip; report it as an inference, not as parser output.
            const skip = flags & 1 ? extraBeforeFooter : 0;
            skn.layout = inspectLayout(raw, skn, skip, detail || Boolean(error));
            if (skn.layout.error) throw new Error(skn.layout.error);
            const bad = skn.layout.nonFiniteVertices;
            if (bad.position) totals.affected.nonFinitePosition.push(key);
            if (bad.normal) totals.affected.nonFiniteNormal.push(key);
            if (bad.uv) totals.affected.nonFiniteUv.push(key);
            if (detail && skip !== 0) skn.withoutSkip = inspectLayout(raw, skn, 0, true);
          } catch (e) {
            totals.rawProbeFailures++;
            row.rawError = e.message;
          }
        }
        if (error) row.failure = { stage, message: error };
        if (detail || error || row.rawError) emit(row);
      }
    } catch (e) {
      totals.archiveFailures++;
      emit({ type: 'archiveFailure', champion, filename, message: e.message });
    } finally {
      await file?.close();
    }
  }
  emit({ type: 'totals', mode: detail ? 'targets' : 'all', ...totals });
  if (totals.failed || totals.archiveFailures || totals.rawProbeFailures) process.exitCode = 1;
}

const [dir, ...args] = process.argv.slice(2);
if (dir === '--help' || dir === '-h') console.log(usage);
else if (!dir || (args.some((arg) => arg.startsWith('--'))
  && (args.length !== 1 || !['--all', '--targets'].includes(args[0])))) {
  console.error(usage);
  process.exitCode = 2;
} else {
  const selectors = args[0] === '--all' ? [] : !args.length || args[0] === '--targets' ? defaultTargets : args;
  try {
    await scan(dir, selectors);
  } catch (e) {
    console.error(e.message);
    process.exitCode = 2;
  }
}
