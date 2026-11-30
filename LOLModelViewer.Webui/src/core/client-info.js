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
  const label = { cn: '国服', global: '国际服', unknown: '服务区未知' }[kind];
  const badge = { cn: '🏮 国服', global: '🌍 国际服', unknown: '服务区未知' }[kind];
  return {
    kind, badge, name: root.name,
    rows: [
      ['服务区', label],
      ['平台', platform],
      ['游戏版本', version ?? '未检测到'],
      ['构建号', build],
      ['分支', branch],
      ['发布渠道', channel],
      ['版本来源', metadata?.path],
    ].filter(([, value]) => value),
  };
}
