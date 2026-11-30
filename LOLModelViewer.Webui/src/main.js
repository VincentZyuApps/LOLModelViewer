import '@fontsource-variable/cinzel';
import '@fontsource-variable/noto-serif-sc';
import './style.css';
import { folderFromFiles, scanFolder } from './core/catalog.js';
import { readClientInfo } from './core/client-info.js';
import { championNames, englishLocales, openGameData, skinOptions } from './core/game-data.js';
import { authorizeFolder, readSavedFolder, saveFolder } from './core/saved-folder.js';
import { decodeTexture } from './core/textures.js';
import { Viewport } from './viewport.js';
import { connectNativeUi } from './native-ui.js';

if (window.chrome?.webview) document.documentElement.classList.add('native-shell');

const $ = (id) => document.getElementById(id);
const ui = Object.fromEntries(['theme', 'choose-dir', 'restore-folder', 'folder-files', 'source', 'library', 'library-count', 'filter', 'skin', 'reset', 'view-modes', 'empty', 'empty-title', 'empty-note', 'status', 'stats', 'warnings', 'warning-list', 'poster', 'poster-image', 'poster-toggle', 'viewport'].map((id) => [id, $(id)]));
const info = Object.fromEntries(['model-heading', 'model-name', 'model-skin', 'model-info', 'model-facts', 'model-textures', 'texture-list'].map((id) => [id, $(id)]));
const aliases = new Map(Object.entries({ Garen: '盖伦', Ahri: '阿狸', Jinx: '金克丝', Ashe: '艾希', Teemo: '提莫', Lux: '拉克丝', Malphite: '墨菲特', Yasuo: '亚索', Kaisa: '卡莎', Ezreal: '伊泽瑞尔', Annie: '安妮', Vayne: '薇恩', LeeSin: '李青', Caitlyn: '凯特琳', Darius: '德莱厄斯' }));
let metadata = new Map(), englishMetadata = new Map(), gameData = openGameData();
let summaryReady = Promise.resolve();
const namesFor = (name) => championNames(name, metadata.get(name.toLowerCase()), englishMetadata.get(name.toLowerCase())?.row, aliases.get(name));
const titleFor = (name) => namesFor(name).name;
const summaryIndex = (summary) => new Map((Array.isArray(summary?.value) ? summary.value : [])
  .filter((row) => row?.id > 0 && typeof row.alias === 'string')
  .map((row) => [row.alias.toLowerCase(), { row, locale: summary.locale }]));
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
const wasmOriginPath = new URL(`${import.meta.env.BASE_URL}wasm`, document.baseURI).href;
const narrowScreen = matchMedia('(max-width: 760px)');
let manualViewMode = false;
let viewport, viewportError;
try { viewport = new Viewport($('viewport')); }
catch { viewportError = '浏览器无法启动 WebGL 2。请在 Edge 或 Chrome 中启用图形加速后重试。'; }

let catalog = [], current = null, source = 0, sequence = 0, request = 0, pending;
let posterUrl;
function showPoster(show) {
  ui.poster.hidden = !show;
  ui.viewport.classList.toggle('poster-covered', show);
  ui['poster-toggle'].setAttribute('aria-pressed', String(show));
}
function clearPoster() {
  showPoster(false);
  ui['poster-toggle'].disabled = true;
  ui['poster-image'].removeAttribute('src');
  if (posterUrl) URL.revokeObjectURL(posterUrl);
  posterUrl = undefined;
}
async function loadPoster(data, skin, op, label) {
  const blob = await data.splash(skin);
  if (!blob || op !== sequence) return;
  posterUrl = URL.createObjectURL(blob);
  ui['poster-image'].alt = `${label}原画`;
  ui['poster-image'].src = posterUrl;
  ui['poster-toggle'].disabled = false;
}
ui['poster-toggle'].addEventListener('click', () => showPoster(ui.poster.hidden));
function status(message, error = false) {
  ui.status.textContent = message;
  ui.status.dataset.error = String(error);
}
function empty(title, detail) {
  ui.empty.hidden = false;
  ui['empty-title'].textContent = title;
  ui['empty-note'].textContent = detail;
}
function modelHeading(name, skin = '') {
  info['model-heading'].hidden = !name;
  info['model-name'].textContent = name;
  info['model-name'].title = name;
  info['model-skin'].hidden = !skin;
  info['model-skin'].textContent = skin;
  info['model-skin'].title = skin;
}
function showModelInfo(file, version, id, model, textures, triangles) {
  const number = (value) => value.toLocaleString();
  const counts = `${number(model.position.length / 3)} 顶点 · ${number(triangles)} 三角面`;
  const ready = textures.filter(Boolean).length;
  const fields = [
    ['资源包', file.name], ['WAD 版本', version], ['皮肤编号', `skin${id}`],
    ['SKN 版本', model.sknVersion], ['网格大小', `${number(model.meshSize)} 字节`],
    ['可见子网格', `${model.parts.filter((part) => !part.hidden && part.indexCount > 0).length} / ${model.parts.length}`],
    ['皮肤配置', model.configPath], ['网格引用', model.meshLabel],
  ];
  const item = (tag, textContent) => Object.assign(document.createElement(tag), { textContent });
  info['model-facts'].replaceChildren(...fields.map(([label, value]) => {
    const field = document.createElement('div');
    field.append(item('dt', label), item('dd', value));
    return field;
  }));
  info['model-textures'].hidden = !model.textures.length;
  info['texture-list'].replaceChildren(...model.textures.map(({ label }, i) => {
    const texture = textures[i];
    return item('li', `${label} · ${texture ? `${texture.width} × ${texture.height}` : '未解码'}`);
  }));
  ui.warnings.hidden = !model.warnings.length;
  ui['warning-list'].replaceChildren(...model.warnings.map((message) => item('li', message)));
  ui.stats.textContent = `${counts} · ${ready ? `${ready} 张贴图` : '无可用贴图'}${model.warnings.length ? ` · ${model.warnings.length} 项提示` : ''}`;
  info['model-info'].hidden = false;
}
function clearModel(title, note) {
  viewport?.clear();
  ui.reset.disabled = true;
  info['model-info'].hidden = true;
  ui.stats.textContent = '';
  empty(title, note);
}
function failed(error) {
  const detail = error instanceof Error ? error.message : String(error);
  clearModel('无法显示此模型', detail);
  status(detail, true);
}
function invoke(file, champion, skin) {
  pending?.reject(new DOMException('已切换资源', 'AbortError'));
  return new Promise((resolve, reject) => {
    pending = { request: ++request, resolve, reject };
    worker.postMessage({ request, source, file, champion, skin });
  });
}
worker.onmessage = ({ data }) => {
  if (!pending || data.request !== pending.request) return;
  const { resolve, reject } = pending;
  pending = undefined;
  if (data.error) reject(new Error(data.error)); else resolve(data);
};
worker.onerror = () => {
  if (pending) { pending.reject(new Error('后台模型读取器异常')); pending = undefined; }
};

const portraitReads = new Map(), portraitUrls = new Map();
const portraitPath = (name) => metadata.get(name.toLowerCase())?.row.squarePortraitPath
  || englishMetadata.get(name.toLowerCase())?.row.squarePortraitPath;
function readPortrait(name) {
  if (!portraitReads.has(name)) {
    const path = portraitPath(name);
    portraitReads.set(name, Promise.resolve(gameData.portrait(path)).catch(() => null));
  }
  return portraitReads.get(name);
}
const portraitObserver = new IntersectionObserver((items) => {
  for (const { target, isIntersecting } of items) {
    if (!isIntersecting || !target.isConnected) continue;
    portraitObserver.unobserve(target);
    const { champion } = target.closest('button').dataset;
    const revision = source;
    void readPortrait(champion).then((blob) => {
      if (!blob || revision !== source || !target.isConnected) return;
      if (!portraitUrls.has(champion)) portraitUrls.set(champion, URL.createObjectURL(blob));
      target.src = portraitUrls.get(champion);
    });
  }
}, { root: ui.library, rootMargin: '48px 0px' });

function renderCatalog() {
  portraitObserver.disconnect();
  const portraits = [];
  const query = ui.filter.value.trim().toLowerCase();
  const entries = catalog.filter(({ name }) => {
    const names = namesFor(name);
    return `${names.name} ${names.title} ${name}`.toLowerCase().includes(query);
  });
  const items = entries.map((entry) => {
    const item = document.createElement('li'), button = document.createElement('button');
    button.type = 'button';
    button.dataset.champion = entry.name;
    if (entry.name === current?.name) button.setAttribute('aria-current', 'true');
    const { name, title } = namesFor(entry.name);
    const portrait = Object.assign(document.createElement('img'), { className: 'champion-portrait', alt: '', decoding: 'async' });
    const text = Object.assign(document.createElement('span'), { className: 'champion-label' });
    text.append(Object.assign(document.createElement('span'), { className: 'champion-name', textContent: name }));
    if (title) text.append(Object.assign(document.createElement('span'), { className: 'alias', textContent: title }));
    if (portraitPath(entry.name)) {
      button.dataset.portrait = 'true';
      if (portraitUrls.has(entry.name)) portrait.src = portraitUrls.get(entry.name);
      else portraits.push(portrait);
    }
    button.append(portrait, text);
    button.title = [name, title].filter(Boolean).join(' · ');
    button.addEventListener('click', () => selectChampion(entry));
    item.append(button);
    return item;
  });
  ui.library.replaceChildren(...items);
  if (!native) portraits.forEach((portrait) => portraitObserver.observe(portrait));
  ui['library-count'].textContent = `${entries.length} / ${catalog.length} 个基础包`;
}

function mountCatalog(entries, label, files) {
  const revision = ++source;
  for (const url of portraitUrls.values()) URL.revokeObjectURL(url);
  portraitUrls.clear();
  portraitReads.clear();
  sequence++;
  catalog = entries;
  current = null;
  metadata = new Map();
  englishMetadata = new Map();
  gameData = openGameData(files);
  clearPoster();
  ui.source.textContent = label;
  ui.filter.disabled = false;
  ui.filter.value = '';
  renderCatalog();
  // Keep the directory scan cheap: open only one WAD after user chooses a hero.
  ui.skin.disabled = true;
  ui.skin.removeAttribute('title');
  ui.skin.replaceChildren(new Option('请先选择英雄'));
  modelHeading('');
  clearModel('从左侧选择英雄', '点击英雄后读取默认造型，再从上方切换皮肤。');
  status(`已找到 ${entries.length} 个基础包，未读取模型内容`);
  const summaryPath = 'v1/champion-summary.json';
  summaryReady = Promise.all([
    gameData.jsonEntry(summaryPath, ['zh_cn', 'zh_tw']).catch(() => null),
    gameData.jsonEntry(summaryPath, englishLocales).catch(() => null),
  ]).then(([local, english]) => {
    if (revision !== source) return;
    metadata = summaryIndex(local);
    englishMetadata = summaryIndex(english);
    renderCatalog();
  });
}

async function selectChampion(entry) {
  const op = ++sequence;
  const item = current = { name: entry.name, file: null };
  for (const btn of ui.library.querySelectorAll('button')) {
    if (btn.dataset.champion === entry.name) btn.setAttribute('aria-current', 'true');
    else btn.removeAttribute('aria-current');
  }
  ui.skin.disabled = true;
  ui.skin.removeAttribute('title');
  clearPoster();
  ui.skin.replaceChildren(new Option('读取皮肤目录…'));
  modelHeading(titleFor(entry.name));
  clearModel('正在读取英雄包', titleFor(entry.name));
  status(`正在读取 ${entry.name} 的 WAD 目录…`);
  try {
    item.file = await entry.getFile();
    if (op !== sequence) return;
    const data = gameData;
    const details = summaryReady.then(() => {
      if (op !== sequence) return [];
      const key = item.name.toLowerCase();
      const read = (entry, locales) => entry ? data.json(`v1/champions/${entry.row.id}.json`, locales).catch(() => null) : null;
      const local = metadata.get(key), english = englishMetadata.get(key);
      return Promise.all([read(local, [local?.locale]), read(english ?? local, englishLocales)]);
    });
    const [{ skins, version }, [champion, englishChampion]] = await Promise.all([invoke(item.file, item.name), details]);
    if (op !== sequence) return;
    if (!skins.length) throw new Error('此资源包未找到常规皮肤配置，可能是其他游戏单位或尚不支持。');
    item.version = version;
    item.skins = new Map(skinOptions(champion, skins, englishChampion).map((skin) => [skin.id, skin]));
    ui.skin.replaceChildren(...[...item.skins.values()].map(({ id, label }) => new Option(label, String(id))));
    ui.skin.disabled = false;
    await selectSkin(skins[0]);
  } catch (e) {
    if (op !== sequence) return;
    ui.skin.replaceChildren(new Option('无可用皮肤'));
    failed(e);
  }
}

async function selectSkin(id) {
  if (!current?.file) return;
  const op = ++sequence, { file, name, version, skins } = current;
  const { label, skin } = skins.get(id);
  ui.skin.title = label;
  clearPoster();
  modelHeading(titleFor(name), label);
  clearModel('正在加载模型', `${titleFor(name)} · ${label}`);
  loadPoster(gameData, skin, op, label).catch(() => {});
  status(`正在读取 ${name} / skin${id}…`);
  try {
    if (viewportError) throw new Error(viewportError);
    const { model } = await invoke(file, name, id);
    if (op !== sequence) return;
    const textures = [];
    for (const texture of model.textures) {
      if (op !== sequence) return;
      try { textures.push(await decodeTexture(texture.bytes, wasmOriginPath)); }
      catch (e) { textures.push(null); model.warnings.push(`${texture.label}：${e.message}`); }
    }
    if (op !== sequence) return;
    applyDefaultViewMode();
    const triangles = viewport.setModel(model, textures);
    ui.empty.hidden = true;
    ui.reset.disabled = false;
    showModelInfo(file, version, id, model, textures, triangles);
    status('模型已加载');
  } catch (e) { if (op === sequence) failed(e); }
}

let folderRequest = 0;
let clientInfo;
const clientBadge = $('client-badge'), clientInfoButton = $('client-info-button'), clientPopup = $('client-info');
function showClientInfo(info) {
  clientInfo = info;
  clientBadge.dataset.kind = info.kind;
  clientBadge.textContent = info.badge;
  clientBadge.hidden = clientInfoButton.hidden = false;
  $('brand-idle').hidden = true;
  const rows = [['目录名称', info.name], ...info.rows];
  $('client-info-rows').replaceChildren(...rows.flatMap(([key, value]) => [
    Object.assign(document.createElement('dt'), { textContent: key }),
    Object.assign(document.createElement('dd'), { textContent: value }),
  ]));
}
function positionClientPopup() {
  const rect = clientInfoButton.getBoundingClientRect();
  clientPopup.style.setProperty('--popup-left', `${Math.max(8, Math.min(rect.left, innerWidth - 368))}px`);
  clientPopup.style.setProperty('--popup-top', `${rect.bottom + 6}px`);
}
clientPopup.addEventListener('beforetoggle', (event) => { if (event.newState === 'open') positionClientPopup(); });
window.addEventListener('resize', () => { if (clientPopup.matches(':popover-open')) positionClientPopup(); });
let savedFolder, nativeSaved = false, nativeRequest, nativeInput;
let saveQueue = Promise.resolve();
const native = window.chrome?.webview;
const restoreButton = ui['restore-folder'];
const folderLoading = $('folder-loading'), folderStep = $('folder-loading-step');
function updateRestoreButton() {
  const available = native ? nativeSaved : Boolean(savedFolder);
  const busy = Boolean(nativeRequest) || !folderLoading.hidden;
  ui['choose-dir'].disabled = busy;
  restoreButton.disabled = !available || busy;
  restoreButton.title = savedFolder ? `恢复 ${savedFolder.name}` : available ? '恢复上次成功加载的目录' : '尚未记住客户端目录';
}
function setFolderLoading(step = '') {
  folderLoading.hidden = !step;
  folderStep.textContent = step;
  updateRestoreButton();
}
function afterLoadingPaint() {
  // Allow a paint before indexing many files, without stalling hidden windows.
  return new Promise((resolve) => {
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(finish); });
    const timer = setTimeout(finish, 100);
    function finish() {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      resolve();
    }
  });
}
async function useFolder(readHandle, revision, initialStep = '正在扫描英雄资源…') {
  setFolderLoading(initialStep);
  try {
    await afterLoadingPaint();
    if (folderRequest !== revision) return false;
    const handle = readHandle();
    setFolderLoading('正在扫描英雄资源…');
    const [{ entries, region, gameData: files }, info] = await Promise.all([scanFolder(handle), readClientInfo(handle)]);
    if (folderRequest !== revision) return false;
    mountCatalog(entries, `${handle.name}${region ? ` · ${region}` : ''}`, files);
    showClientInfo(info);
    return true;
  } finally {
    if (folderRequest === revision && !native) setFolderLoading();
  }
}
async function restoreWeb(interactive) {
  const handle = savedFolder;
  if (!handle) return;
  const revision = ++folderRequest;
  try {
    if (!await authorizeFolder(handle, interactive)) {
      if (revision === folderRequest) status(interactive
        ? '未获得目录读取权限，请重试或重新选择客户端目录。'
        : '已记住上次的目录，点击「恢复上次客户端」重新授权。', interactive);
      return;
    }
    if (revision === folderRequest) await useFolder(() => handle, revision);
  } catch (e) {
    if (revision === folderRequest) status(`无法恢复上次的客户端，请重新选择目录。${e.message}`, true);
  }
}
function finishNative() {
  nativeInput?.remove();
  nativeInput = undefined;
  nativeRequest = undefined;
  folderRequest++;
  setFolderLoading();
}
function requestNative(action) {
  if (nativeRequest) return;
  const id = ++folderRequest;
  nativeRequest = id;
  nativeInput = ui['folder-files'].cloneNode();
  nativeInput.id = `folder-files-${id}`;
  nativeInput.addEventListener('change', (event) => void loadPickedFiles(event.currentTarget, id), { once: true });
  ui['folder-files'].after(nativeInput);
  updateRestoreButton();
  native.postMessage({ action, id });
}
restoreButton.addEventListener('click', () => native ? requestNative('restore') : restoreWeb(true));
ui['choose-dir'].addEventListener('click', async () => {
  if (native) { requestNative('pick'); return; }
  if (!window.showDirectoryPicker) { ui['folder-files'].click(); return; }
  const revision = ++folderRequest;
  try {
    const handle = await window.showDirectoryPicker({ mode: 'read' });
    if (folderRequest === revision && await useFolder(() => handle, revision) && folderRequest === revision) {
      savedFolder = handle;
      updateRestoreButton();
      saveQueue = saveQueue.then(() => saveFolder(handle)).catch(() => {
        if (folderRequest === revision && !current) status('已加载客户端，但浏览器未能保存目录供下次恢复。', true);
      });
    }
  } catch (e) { if (folderRequest === revision && e.name !== 'AbortError') status(e.message, true); }
});
async function loadPickedFiles(input, nativeId) {
  if (nativeId !== undefined ? nativeRequest !== nativeId : !input.files.length) return;
  const revision = nativeId ?? ++folderRequest;
  let loaded = false;
  try { loaded = await useFolder(() => folderFromFiles(input.files), revision, '正在整理本地文件…'); }
  catch (e) { if (folderRequest === revision) status(e.message, true); }
  finally {
    input.value = '';
    if (nativeId !== undefined && nativeRequest === nativeId) native.postMessage({ action: 'result', id: revision, loaded });
  }
}
ui['folder-files'].addEventListener('change', (event) => void loadPickedFiles(event.currentTarget));
ui.filter.addEventListener('input', renderCatalog);
ui.skin.addEventListener('change', () => selectSkin(Number(ui.skin.value)));
ui.reset.addEventListener('click', () => viewport?.reset());
function setViewMode(mode) {
  for (const item of ui['view-modes'].children) {
    item.setAttribute('aria-pressed', String(item.dataset.mode === mode));
  }
  viewport?.setMode(mode);
}
function applyDefaultViewMode() {
  if (!manualViewMode) setViewMode(narrowScreen.matches ? 'triple-y' : 'triple-x');
}
narrowScreen.addEventListener('change', () => {
  if (ui.empty.hidden) applyDefaultViewMode();
});
ui['view-modes'].addEventListener('click', (e) => {
  const button = e.target.closest('button[data-mode]');
  if (!button) return;
  manualViewMode = true;
  showPoster(false);
  setViewMode(button.dataset.mode);
});
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
const themeLabels = { system: '🖥️ 跟随系统', light: '☀️ 浅色模式', dark: '🌙 深色模式' };
let themeMode = 'system';
try { themeMode = localStorage.getItem('lol-viewer-theme') ?? 'system'; } catch { /* optional */ }
if (!(themeMode in themeLabels)) themeMode = 'system';
const applyTheme = () => {
  const dark = themeMode === 'dark' || (themeMode === 'system' && systemTheme.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  ui.theme.textContent = themeLabels[themeMode];
  viewport?.setTheme(dark);
};
ui.theme.addEventListener('click', () => {
  themeMode = themeMode === 'system' ? 'light' : themeMode === 'light' ? 'dark' : 'system';
  applyTheme();
  try { localStorage.setItem('lol-viewer-theme', themeMode); } catch { /* optional */ }
});
systemTheme.addEventListener('change', () => { if (themeMode === 'system') applyTheme(); });
applyTheme();
if (viewportError) status(viewportError, true);
if (native) {
  connectNativeUi(native, (option, enabled) => viewport?.setOption(option, enabled), () => ({ clientInfo, sourceRevision: source }));
  native.addEventListener('message', ({ data }) => {
    if (data.type === 'folder-state') {
      nativeSaved = data.saved;
      updateRestoreButton();
      if (nativeSaved && folderRequest === 0) requestNative('restore');
    } else if (data.type === 'folder-loading' && data.id === nativeRequest) {
      setFolderLoading('正在读取客户端目录…');
    } else if (data.type === 'folder-end' && data.id === nativeRequest) {
      nativeSaved = data.saved;
      finishNative();
      if (data.error) status(data.error, true);
    } else if (data.type === 'portrait-request' && data.revision === source && portraitPath(data.champion)) {
      const { champion, revision } = data;
      void readPortrait(champion).then((blob) => {
        if (revision !== source) return;
        const send = (value) => {
          if (revision === source) native.postMessage({ action: 'portrait', revision, champion, value });
        };
        if (!blob) { send(null); return; }
        const reader = new FileReader();
        reader.onload = () => send(String(reader.result).split(',', 2)[1]);
        reader.onerror = () => send(null);
        reader.readAsDataURL(blob);
      });
    }
  });
  native.postMessage({ action: 'ready' });
} else if (window.showDirectoryPicker) {
  readSavedFolder().then((handle) => {
    if (savedFolder || handle?.kind !== 'directory') return;
    savedFolder = handle;
    updateRestoreButton();
    if (folderRequest === 0) void restoreWeb(false);
  }).catch(() => {});
}
