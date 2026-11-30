import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSemver, bump, check, VersionError } from './bump.mjs';

function makeRoot() {
  const root = mkdtempSync(path.join(tmpdir(), 'lol-version-test-'));
  mkdirSync(path.join(root, 'LOLModelViewer.Webui'), { recursive: true });
  mkdirSync(path.join(root, 'LOLModelViewer.Winui'), { recursive: true });
  writeFileSync(
    path.join(root, 'LOLModelViewer.Webui', 'package.json'),
    JSON.stringify({ name: 'lol-model-viewer-local', version: '0.1.1' }, null, 2) + '\n',
  );
  const lock = {
    name: 'lol-model-viewer-local',
    version: '0.1.1',
    lockfileVersion: 3,
    packages: { '': { name: 'lol-model-viewer-local', version: '0.1.1' }, 'node_modules/three': { version: '0.187.0' } },
  };
  writeFileSync(path.join(root, 'LOLModelViewer.Webui', 'package-lock.json'), JSON.stringify(lock, null, 2) + '\n');
  writeFileSync(
    path.join(root, 'LOLModelViewer.Winui', 'LOLModelViewer.Winui.csproj'),
    '<Project>\n  <PropertyGroup>\n    <Version>0.1.1</Version>\n  </PropertyGroup>\n</Project>\n',
  );
  return root;
}

function read(root, relative) {
  return JSON.parse(readFileSync(path.join(root, relative), 'utf8'));
}

test('updates all stable version entries', () => {
  const root = makeRoot();
  try {
    assert.equal(bump('0.1.3', root), '0.1.3');
    assert.equal(read(root, 'LOLModelViewer.Webui/package.json').version, '0.1.3');
    assert.equal(read(root, 'LOLModelViewer.Webui/package-lock.json').version, '0.1.3');
    assert.equal(read(root, 'LOLModelViewer.Webui/package-lock.json').packages[''].version, '0.1.3');
    const csproj = readFileSync(path.join(root, 'LOLModelViewer.Winui', 'LOLModelViewer.Winui.csproj'), 'utf8');
    assert.match(csproj, /<Version>0\.1\.3<\/Version>/);
    assert.equal(check(root), '0.1.3');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('supports prerelease and build metadata', () => {
  const root = makeRoot();
  try {
    bump('1.4.0-rc.2+windows.7', root);
    assert.equal(check(root), '1.4.0-rc.2+windows.7');
    assert.ok(parseSemver('1.4.0-rc.2+windows.7'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('rejects invalid semver', () => {
  for (const value of ['1.2', 'v1.2.3', '01.2.3', '1.2.3-01', '1.2.3+']) {
    assert.throws(() => parseSemver(value), VersionError);
  }
});

test('check detects unsynchronized package version', () => {
  const root = makeRoot();
  try {
    const target = path.join(root, 'LOLModelViewer.Webui', 'package.json');
    writeFileSync(target, JSON.stringify({ name: 'lol-model-viewer-local', version: '9.9.9' }, null, 2) + '\n');
    assert.throws(() => check(root), /9\.9\.9/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('dependency versions stay unchanged', () => {
  const root = makeRoot();
  try {
    bump('2.0.0-beta.1', root);
    const dep = read(root, 'LOLModelViewer.Webui/package-lock.json').packages['node_modules/three'];
    assert.deepEqual(dep, { version: '0.187.0' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});