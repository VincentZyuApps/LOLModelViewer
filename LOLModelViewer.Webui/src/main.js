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
import { applyDom, applyHtmlLang, errorMessage, formatMessage, getLocale, initLocale, localeIds, localeLabel, LocalizedError, message, persistLocale, setLocale, t } from './i18n.js';
import { createProgress, yieldToPaint } from './progress.js';
import { version } from '../package.json';

initLocale();
applyHtmlLang();

if (window.chrome?.webview) document.documentElement.classList.add('native-shell');

const $ = (id) => document.getElementById(id);
const ui = Object.fromEntries(['font', 'theme', 'choose-dir', 'restore-folder', 'folder-files', 'brand-idle', 'source', 'library', 'library-count', 'filter', 'skin', 'reset', 'view-modes', 'empty', 'empty-title', 'empty-note', 'status', 'stats', 'warnings', 'warning-list', 'poster', 'poster-image', 'poster-toggle', 'viewport'].map((id) => [id, $(id)]));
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
catch { viewportError = new LocalizedError('web.errWebgl'); }

let catalog = [], current = null, source = 0, sequence = 0, request = 0, pending;
let sourceInfo;
const sourceLabel = () => {
  if (!sourceInfo) return t('web.sourceNone');
  const region = sourceInfo.region ? t(sourceInfo.region === 'simplified' ? 'web.scriptSimplified' : 'web.scriptTraditional') : '';
  return `${sourceInfo.name}${region ? ` · ${region}` : ''}`;
};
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
  ui['poster-image'].alt = t('web.posterAlt', { label });
  ui['poster-image'].src = posterUrl;
  ui['poster-toggle'].disabled = false;
}
ui['poster-toggle'].addEventListener('click', () => showPoster(ui.poster.hidden));
let statusMessage = message(window.chrome?.webview ? 'native.statusIdle' : 'web.statusIdle');
let emptyMessages = [message('web.emptyTitle'), message('web.emptyNote')];
function renderStatus() {
  ui.status.textContent = formatMessage(statusMessage);
}
function status(content, error = false) {
  statusMessage = content;
  renderStatus();
  ui.status.dataset.error = String(error);
}
function renderEmpty() {
  ui['empty-title'].textContent = formatMessage(emptyMessages[0]);
  ui['empty-note'].textContent = formatMessage(emptyMessages[1]);
}
// 左上角状态文案：未选择 / 加载中 / 已选择 xxx，与 Sky Model Viewer 的标题状态保持一致。
let brandBusy = false, brandClient = null;
function renderBrand() {
  ui['brand-idle'].textContent = brandBusy ? t('web.brandLoading')
    : brandClient ? t('web.brandSelected', { name: brandClient })
    : t('web.brandIdle');
}
function empty(title, detail) {
  emptyMessages = [title, detail];
  ui.empty.hidden = false;
  renderEmpty();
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
  const visible = model.parts.filter((part) => !part.hidden && part.indexCount > 0).length;
  const counts = t('web.statsShapes', { vertices: number(model.position.length / 3), triangles: number(triangles) });
  const ready = textures.filter(Boolean).length;
  const fields = [
    [t('web.factPack'), file.name], [t('web.factWadVersion'), version], [t('web.factSkinId'), `skin${id}`],
    [t('web.factSknVersion'), model.sknVersion], [t('web.factMeshSize'), t('web.bytes', { value: number(model.meshSize) })],
    [t('web.factSubMeshes'), `${visible} / ${model.parts.length}`],
    [t('web.factSkinConfig'), model.configPath], [t('web.factMeshRef'), model.meshLabel],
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
    return item('li', `${label} · ${texture ? `${texture.width} × ${texture.height}` : t('web.undecoded')}`);
  }));
  ui.warnings.hidden = !model.warnings.length;
  ui['warning-list'].replaceChildren(...model.warnings.map((message) => item('li', message)));
  const notes = model.warnings.length ? ` · ${t('web.statsWarnings', { count: model.warnings.length })}` : '';
  ui.stats.textContent = `${counts} · ${ready ? t('web.statsTextures', { count: ready }) : t('web.statsNoTextures')}${notes}`;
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
  const detail = errorMessage(error);
  clearModel(message('web.cannotShow'), detail);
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
  if (pending) { pending.reject(new LocalizedError('web.workerError')); pending = undefined; }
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
  ui['library-count'].textContent = t('web.packsCount', { shown: entries.length, total: catalog.length });
}

function mountCatalog(entries, name, region, files) {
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
  sourceInfo = { name, region };
  ui.source.textContent = sourceLabel();
  ui.filter.disabled = false;
  ui.filter.value = '';
  renderCatalog();
  // Keep the directory scan cheap: open only one WAD after user chooses a hero.
  ui.skin.disabled = true;
  ui.skin.removeAttribute('title');
  ui.skin.replaceChildren(new Option(t('web.skinFirst')));
  modelHeading('');
  clearModel(message('web.pickChampion'), message('web.pickChampionNote'));
  status(message('web.foundPacks', { count: entries.length }));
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
  ui.skin.replaceChildren(new Option(t('web.readingSkins')));
  modelHeading(titleFor(entry.name));
  clearModel(message('web.readingPacks'), titleFor(entry.name));
  status(message('web.readingWad', { name: entry.name }));
  beginProgress(message('web.loadingModels'), message('web.stepReadingPack', { name: entry.name }));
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
    if (!skins.length) throw new LocalizedError('web.noSkinConfig');
    item.version = version;
    item.skins = new Map(skinOptions(champion, skins, englishChampion).map((skin) => [skin.id, skin]));
    ui.skin.replaceChildren(...[...item.skins.values()].map(({ id, label }) => new Option(label, String(id))));
    ui.skin.disabled = false;
    await selectSkin(skins[0]);
  } catch (e) {
    if (op !== sequence) return;
    ui.skin.replaceChildren(new Option(t('web.noSkins')));
    failed(e);
  } finally {
    if (op === sequence) endProgress();
  }
}

async function selectSkin(id) {
  if (!current?.file) return;
  const op = ++sequence, { file, name, version, skins } = current;
  const { label, labelMessage, skin } = skins.get(id);
  ui.skin.title = label;
  clearPoster();
  modelHeading(titleFor(name), label);
  clearModel(message('web.loadingModels'), () => `${titleFor(name)} · ${formatMessage(labelMessage)}`);
  loadPoster(gameData, skin, op, label).catch(() => {});
  status(message('web.readingSkin', { name, id }));
  beginProgress(message('web.loadingModels'), message('web.stepParsingSkin'));
  try {
    if (viewportError) throw viewportError;
    const { model } = await invoke(file, name, id);
    if (op !== sequence) return;
    const total = model.textures.length;
    const textures = [];
    for (let index = 0; index < total; index++) {
      if (op !== sequence) return;
      const texture = model.textures[index];
      // 报进度「解码贴图 i / n · X%」，并在每张之间让出一帧（对策 A 的分片让步）。
      progress.step(message('web.stepDecodingTextures'), index + 1, total);
      try { textures.push(await decodeTexture(texture.bytes, wasmOriginPath, yieldToPaint)); }
      catch (e) { textures.push(null); model.warnings.push(`${texture.label}：${e.message}`); }
      await yieldToPaint();
    }
    if (op !== sequence) return;
    progress.step(message('web.stepUploading'), total, total);
    applyDefaultViewMode();
    const triangles = viewport.setModel(model, textures);
    ui.empty.hidden = true;
    ui.reset.disabled = false;
    showModelInfo(file, version, id, model, textures, triangles);
    status(message('web.modelLoaded'));
  } catch (e) { if (op === sequence) failed(e); }
  finally { if (op === sequence) endProgress(); }
}

let folderRequest = 0;
let clientInfo, clientInfoRaw;
const clientBadge = $('client-badge'), clientInfoButton = $('client-info-button'), clientPopup = $('client-info');
const badgeKeys = { cn: 'web.badgeCn', global: 'web.badgeGlobal', unknown: 'web.badgeUnknown' };
const regionKeys = { cn: 'web.regionCn', global: 'web.regionGlobal' };
// 组织成两端都能直接展示的结构：徽标 + 已本地化的键值行。
function showClientInfo(data) {
  clientInfoRaw = data;
  const badge = t(badgeKeys[data.kind] ?? 'web.badgeUnknown');
  const region = regionKeys[data.kind] ? t(regionKeys[data.kind]) : null;
  const rows = [
    [t('web.infoRegion'), region],
    [t('web.infoPlatform'), data.platform],
    [t('web.infoVersion'), data.version],
    [t('web.infoBuild'), data.build],
    [t('web.infoBranch'), data.branch],
    [t('web.infoChannel'), data.channel],
    [t('web.infoSource'), data.source],
  ].filter(([, value]) => value != null && value !== '');
  clientInfo = { kind: data.kind, badge, rows };
  clientBadge.dataset.kind = data.kind;
  clientBadge.textContent = badge;
  clientBadge.hidden = clientInfoButton.hidden = false;
  brandClient = data.name;
  renderBrand();
  $('client-info-rows').replaceChildren(...[[t('web.infoDirName'), data.name], ...rows].flatMap(([key, value]) => [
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
const progress = createProgress({
  overlay: $('folder-loading'),
  title: $('folder-loading-title'),
  step: $('folder-loading-step'),
  bar: $('folder-loading-bar'),
});
function updateRestoreButton() {
  const available = native ? nativeSaved : Boolean(savedFolder);
  const busy = Boolean(nativeRequest) || progress.busy;
  ui['choose-dir'].disabled = busy;
  restoreButton.disabled = !available || busy;
  restoreButton.title = savedFolder ? t('shared.restoreTipName', { name: savedFolder.name })
    : available ? t('shared.restoreTipReady') : t('shared.restoreTipEmpty');
}
// 选目录阶段的浮层：文案由 message 对象下发，切语言可重绘。
function setFolderLoading(step) {
  if (step) progress.begin(message('web.loadingTitle'), step);
  else progress.end();
  brandBusy = Boolean(step);
  renderBrand();
  updateRestoreButton();
}
function beginProgress(title, step) {
  progress.begin(title, step);
  updateRestoreButton();
}
function endProgress() {
  progress.end();
  updateRestoreButton();
}
async function useFolder(readHandle, revision, initialStep = message('web.scanningChampions')) {
  setFolderLoading(initialStep);
  try {
    await yieldToPaint();
    if (folderRequest !== revision) return false;
    const handle = await readHandle();
    setFolderLoading(message('web.scanningChampions'));
    const [{ entries, region, gameData: files }, data] = await Promise.all([
      scanFolder(handle, (count) => progress.step(message('web.scannedFiles'), count, 0)),
      readClientInfo(handle),
    ]);
    if (folderRequest !== revision) return false;
    mountCatalog(entries, handle.name, region, files);
    showClientInfo(data);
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
      if (revision === folderRequest) status(message(interactive ? 'web.restoreDenied' : 'web.restoreHint'), interactive);
      return;
    }
    if (revision === folderRequest) await useFolder(() => handle, revision);
  } catch (e) {
    if (revision === folderRequest) status(() => `${t('web.restoreFailed')} ${formatMessage(errorMessage(e))}`, true);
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
        if (folderRequest === revision && !current) status(message('web.saveFailed'), true);
      });
    }
  } catch (e) { if (folderRequest === revision && e.name !== 'AbortError') status(errorMessage(e), true); }
});
async function loadPickedFiles(input, nativeId) {
  if (nativeId !== undefined ? nativeRequest !== nativeId : !input.files.length) return;
  const revision = nativeId ?? ++folderRequest;
  let loaded = false;
  try {
    loaded = await useFolder(
      () => folderFromFiles(input.files, (done, total) => progress.step(message('web.arrangedFiles'), done, total)),
      revision,
      message('web.arrangingFiles'),
    );
  }
  catch (e) { if (folderRequest === revision) status(errorMessage(e), true); }
  finally {
    input.value = '';
    if (nativeId !== undefined && nativeRequest === nativeId) native.postMessage({ action: 'result', id: revision, loaded });
  }
}
ui['folder-files'].addEventListener('change', (event) => void loadPickedFiles(event.currentTarget));
// 拖动只调整当前页面的资源库宽度；窄屏由媒体查询接管。
const libraryResizer = $('library-resizer');
const applyLibraryWidth = (value) => document.documentElement.style.setProperty('--library-width', `${Math.max(240, Math.min(560, Math.round(value)))}px`);
let libraryOrigin = null;
libraryResizer.addEventListener('pointerdown', (event) => {
  libraryOrigin = { width: ui.library.getBoundingClientRect().width, x: event.clientX };
  libraryResizer.setPointerCapture(event.pointerId);
  libraryResizer.classList.add('dragging');
});
libraryResizer.addEventListener('pointermove', (event) => {
  if (libraryOrigin && libraryResizer.hasPointerCapture(event.pointerId))
    applyLibraryWidth(libraryOrigin.width + event.clientX - libraryOrigin.x);
});
libraryResizer.addEventListener('pointerup', (event) => {
  if (!libraryOrigin) return;
  libraryOrigin = null;
  libraryResizer.releasePointerCapture(event.pointerId);
  libraryResizer.classList.remove('dragging');
});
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
const themeLabels = { system: 'shared.themeSystem', light: 'shared.themeLight', dark: 'shared.themeDark' };
let themeMode = 'system';
try { themeMode = localStorage.getItem('lol-viewer-theme') ?? 'system'; } catch { /* optional */ }
if (!(themeMode in themeLabels)) themeMode = 'system';
const applyTheme = () => {
  const dark = themeMode === 'dark' || (themeMode === 'system' && systemTheme.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  ui.theme.textContent = t(themeLabels[themeMode]);
  viewport?.setTheme(dark);
};
ui.theme.addEventListener('click', () => {
  themeMode = themeMode === 'system' ? 'light' : themeMode === 'light' ? 'dark' : 'system';
  applyTheme();
  try { localStorage.setItem('lol-viewer-theme', themeMode); } catch { /* optional */ }
});
systemTheme.addEventListener('change', () => { if (themeMode === 'system') applyTheme(); });
applyTheme();
const fontLabels = { brand: 'shared.fontBrand', system: 'shared.fontSystem' };
let fontMode = 'brand';
try { fontMode = localStorage.getItem('lol-viewer-font') ?? 'brand'; } catch { /* optional */ }
if (!(fontMode in fontLabels)) fontMode = 'brand';
const applyFont = () => {
  document.documentElement.dataset.font = fontMode;
  ui.font.textContent = t(fontLabels[fontMode]);
};
ui.font.addEventListener('click', () => {
  fontMode = fontMode === 'brand' ? 'system' : 'brand';
  applyFont();
  try { localStorage.setItem('lol-viewer-font', fontMode); } catch { /* optional */ }
});
applyFont();
const languageMenu = $('language-menu'), languageOptions = $('language-options');
$('about-version').textContent = version;
for (const [button, popup] of [[$('language'), languageMenu], [$('about-button'), $('about-menu')]]) {
  const position = () => {
    const rect = button.getBoundingClientRect();
    popup.style.setProperty('--popup-left', `${rect.left}px`);
    popup.style.setProperty('--popup-top', `${rect.bottom + 6}px`);
  };
  popup.addEventListener('beforetoggle', (event) => { if (event.newState === 'open') position(); });
  window.addEventListener('resize', () => { if (popup.matches(':popover-open')) position(); });
}
function renderLanguageOptions() {
  languageOptions.replaceChildren(...localeIds.map((id) => {
    const option = Object.assign(document.createElement('button'), { type: 'button', textContent: localeLabel(id) });
    option.dataset.locale = id;
    option.setAttribute('aria-pressed', String(id === getLocale()));
    option.addEventListener('click', () => { languageMenu.hidePopover?.(); applyLocale(id); });
    return option;
  }));
}
// 切换语言后，把能立即更新的界面文案统一刷新一遍。
function applyLocale(id = getLocale()) {
  if (setLocale(id) !== id) return;
  persistLocale(id);
  applyHtmlLang();
  applyDom();
  renderStatus();
  renderEmpty();
  renderBrand();
  progress.refresh();
  document.title = t('shared.appName');
  applyTheme();
  applyFont();
  updateRestoreButton();
  if (sourceInfo) ui.source.textContent = sourceLabel();
  if (catalog.length) renderCatalog();
  renderLanguageOptions();
  if (clientInfoRaw) showClientInfo(clientInfoRaw);
}
applyLocale();
if (viewportError) status(errorMessage(viewportError), true);
if (native) {
  connectNativeUi(native, (option, enabled) => viewport?.setOption(option, enabled), () => ({ clientInfo, sourceRevision: source }), applyLocale);
  native.addEventListener('message', ({ data }) => {
    if (data.type === 'folder-state') {
      nativeSaved = data.saved;
      updateRestoreButton();
      if (nativeSaved && folderRequest === 0) requestNative('restore');
    } else if (data.type === 'folder-loading' && data.id === nativeRequest) {
      setFolderLoading(message('web.readingClientDir'));
    } else if (data.type === 'folder-end' && data.id === nativeRequest) {
      nativeSaved = data.saved;
      finishNative();
      // 原生只回传错误 key，具体文案由网页按当前语言组织。
      if (data.error) status(message(`native.${data.error}`, { detail: data.detail ?? '' }), true);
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
