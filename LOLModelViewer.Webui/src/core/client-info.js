const codePaths = ['Game/code-metadata.json', 'code-metadata.json'];
const contentPaths = ['Game/content-metadata.json', 'content-metadata.json'];
const settingsPaths = ['LeagueClient/system.yaml', 'system.yaml'];
const metadataPaths = new Set([...codePaths, ...contentPaths, ...settingsPaths].map((path) => path.toLowerCase()));

export function isClientMetadata(path) {
  return metadataPaths.has(path.toLowerCase());
}

async function readMetadata(root, path) {
  try {
    const parts = path.split('/');
    const filename = parts.pop();
    let dir = root;
    for (const part of parts) dir = await dir.getDirectoryHandle(part);
    const file = await (await dir.getFileHandle(filename)).getFile();
    return file.size <= 256 * 1024 ? await file.text() : '';
  } catch {
    return '';
  }
}

function versionOf(text) {
  try {
    const { version } = JSON.parse(text.replace(/^\uFEFF/, ''));
    return typeof version === 'string'
      ? /^(\d+\.\d+)(?:\.(\d+(?:\.\d+)*))?(?:\+branch\.([a-z\d-]+)\.([a-z\d.]+))?$/i.exec(version)
      : null;
  } catch {
    return null;
  }
}

// 返回原始字段，界面文案由调用方按当前语言组织。
export async function readClientInfo(root) {
  async function firstMatch(paths, parse) {
    for (const path of paths) {
      const value = parse(await readMetadata(root, path));
      if (value) return { value, path };
    }
  }
  const settings = (text) => {
    const platform = /^default_region:[ \t]*['"]?([a-z\d_-]+)['"]?[ \t]*(?:#.*)?$/im.exec(text)?.[1]?.toUpperCase();
    const tencent = /^[ \t]+publisher:[ \t]*['"]?tencent['"]?[ \t]*(?:#.*)?$/im.test(text);
    return platform || tencent ? { platform, tencent } : null;
  };
  const [code, config] = await Promise.all([firstMatch(codePaths, versionOf), firstMatch(settingsPaths, settings)]);
  const metadata = code ?? await firstMatch(contentPaths, versionOf);
  const [, version, build, branch, channel] = metadata?.value ?? [];
  const { platform, tencent } = config?.value ?? {};
  const kind = tencent || platform === 'TENCENT' || channel?.toLowerCase() === 'code.publictencent' ? 'cn'
    : channel?.toLowerCase() === 'code.public' || /^(NA1|EUW1|EUN1|KR|JP1|BR1|LA[12]|OC1|TR1|RU|PBE1|SG2|TW2|VN2|TH2|PH2|ME1)$/.test(platform ?? '') ? 'global' : 'unknown';
  return { kind, name: root.name, platform, version, build, branch, channel, source: metadata?.path };
}
