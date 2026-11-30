#!/usr/bin/env node
/**
 * 更新或校验 LOLModelViewer 的跨端产品版本。
 *
 * 版本统一写在三处，需保持一致：
 *   - LOLModelViewer.Webui/package.json            (version)
 *   - LOLModelViewer.Webui/package-lock.json       (version 与 packages[""].version)
 *   - LOLModelViewer.Winui/LOLModelViewer.Winui.csproj (<Version>)
 *
 * 用法：
 *   node scripts/version/bump.mjs 0.1.3   更新所有版本入口为 0.1.3
 *   node scripts/version/bump.mjs --check 校验所有入口是否一致
 *   node scripts/version/bump.mjs --help  显示用法
 */
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
// scripts/version -> 仓库根目录
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..');

const SEMVER_PATTERN = new RegExp(
  '^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)' +
    '(?:-(?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*)(?:\\.(?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*))*)?' +
    '(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?$',
);

export class VersionError extends Error {}

export function parseSemver(value) {
  if (typeof value !== 'string' || !SEMVER_PATTERN.test(value)) {
    throw new VersionError(`Invalid SemVer version: ${JSON.stringify(value)}`);
  }
  return value;
}

const JSON_PATHS = [
  'LOLModelViewer.Webui/package.json',
  'LOLModelViewer.Webui/package-lock.json',
];
const CSPROJ_PATH = 'LOLModelViewer.Winui/LOLModelViewer.Winui.csproj';

function loadJson(root, relative) {
  const target = path.join(root, relative);
  try {
    return JSON.parse(readFileSync(target, 'utf8'));
  } catch (error) {
    throw new VersionError(`Unable to read ${target}: ${error.message}`);
  }
}

function writeJsonAtomic(root, relative, value) {
  const destination = path.join(root, relative);
  const dir = mkdtempSync(path.join(tmpdir(), 'lol-version-'));
  const temporary = path.join(dir, path.basename(destination));
  try {
    writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n', 'utf8');
    renameSync(temporary, destination);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** 读取并校验所有版本入口，返回当前统一版本。 */
export function check(root = REPO_ROOT) {
  const package_ = loadJson(root, JSON_PATHS[0]);
  const lock = loadJson(root, JSON_PATHS[1]);
  const csprojPath = path.join(root, CSPROJ_PATH);
  let csproj;
  try {
    csproj = readFileSync(csprojPath, 'utf8');
  } catch (error) {
    throw new VersionError(`Unable to read ${csprojPath}: ${error.message}`);
  }

  if (typeof package_.version !== 'string') {
    throw new VersionError(`Expected a string version in ${JSON_PATHS[0]}`);
  }
  const version = package_.version;
  const expected = { package: version, lock: version, rootPackage: version, csproj: version };
  const actual = {
    package: package_.version,
    lock: lock.version,
    rootPackage: lock.packages?.['']?.version,
    csproj: null,
  };
  const match = csproj.match(/<Version>\s*([^<]+)\s*<\/Version>/);
  if (match) actual.csproj = match[1].trim();

  const labels = {
    package: `${JSON_PATHS[0]}: version`,
    lock: `${JSON_PATHS[1]}: version`,
    rootPackage: `${JSON_PATHS[1]}: packages[""].version`,
    csproj: `${CSPROJ_PATH}: <Version>`,
  };
  for (const key of Object.keys(expected)) {
    if (actual[key] !== expected[key]) {
      throw new VersionError(
        `${labels[key]} is ${JSON.stringify(actual[key])}, expected ${JSON.stringify(expected[key])}`,
      );
    }
  }
  return version;
}

/** 把所有版本入口统一更新为 next，校验通过后返回新版本。 */
export function bump(next, root = REPO_ROOT) {
  const version = parseSemver(next);
  const package_ = loadJson(root, JSON_PATHS[0]);
  const lock = loadJson(root, JSON_PATHS[1]);
  const csprojPath = path.join(root, CSPROJ_PATH);
  let csproj;
  try {
    csproj = readFileSync(csprojPath, 'utf8');
  } catch (error) {
    throw new VersionError(`Unable to read ${csprojPath}: ${error.message}`);
  }

  package_.version = version;
  lock.version = version;
  if (lock.packages?.['']) lock.packages[''].version = version;
  if (!/^\s*<Version>\s*[^<]+\s*<\/Version>\s*$/m.test(csproj)) {
    throw new VersionError(`Expected exactly one <Version> in ${CSPROJ_PATH}`);
  }
  csproj = csproj.replace(/<Version>\s*[^<]+\s*<\/Version>/, `<Version>${version}</Version>`);

  writeJsonAtomic(root, JSON_PATHS[0], package_);
  writeJsonAtomic(root, JSON_PATHS[1], lock);
  writeFileSync(csprojPath, csproj, 'utf8');
  return check(root);
}

function showHelp() {
  console.log(
    [
      'Update or verify the shared WinUI and WebUI product version.',
      '',
      'Usage:',
      '  node scripts/version/bump.mjs <VERSION>   Update all version entries',
      '  node scripts/version/bump.mjs --check     Verify all entries match',
      '  node scripts/version/bump.mjs --help      Show this help',
    ].join('\n'),
  );
}

export function main(argv = process.argv.slice(2)) {
  const [value, ...extra] = argv;
  try {
    if (value === '--help' || value === '-h') {
      showHelp();
      return 0;
    }
    if (extra.length > 0) {
      throw new VersionError(`Unexpected extra arguments: ${extra.join(' ')}`);
    }
    if (value === '--check') {
      console.log(check());
      return 0;
    }
    if (value === undefined) {
      throw new VersionError('provide either VERSION or --check');
    }
    console.log(`Updated product version to ${bump(value)}`);
    return 0;
  } catch (error) {
    if (error instanceof VersionError) {
      console.error(`version error: ${error.message}`);
      return 1;
    }
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}

function pathToFileURL(value) {
  return new URL(`file:///${value.replace(/\\/g, '/')}`);
}