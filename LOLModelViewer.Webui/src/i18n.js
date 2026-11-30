import zhCN from '../locales/zh-CN.yaml';
import enUS from '../locales/en-US.yaml';
import zhTW from '../locales/zh-TW.yaml';

const bundles = { 'zh-CN': zhCN, 'en-US': enUS, 'zh-TW': zhTW };
const labels = { 'zh-CN': '简体中文', 'en-US': 'English', 'zh-TW': '繁體中文' };
const htmlLangs = { 'zh-CN': 'zh-CN', 'en-US': 'en-US', 'zh-TW': 'zh-TW' };
const STORAGE_KEY = 'lol-viewer-locale';

export const defaultLocale = 'zh-CN';
export const localeIds = Object.keys(bundles);
export const localeLabel = (id) => labels[id] ?? id;
export const localeHtmlLang = (id) => htmlLangs[id] ?? id;

let current = defaultLocale;

export const getLocale = () => current;

function lookup(bundle, key) {
  return key.split('.').reduce((value, part) => (value == null ? undefined : value[part]), bundle);
}

// 取当前语言文案；缺失时回退默认语言，再回退 key 本身。
export function t(key, vars) {
  const value = lookup(bundles[current], key) ?? lookup(bundles[defaultLocale], key);
  if (value == null) return key;
  return vars
    ? String(value).replace(/\{(\w+)\}/g, (whole, name) => (name in vars ? String(vars[name]) : whole))
    : String(value);
}

export const message = (key, vars) => ({ key, vars });

export function formatMessage(value) {
  if (typeof value === 'function') return value();
  return typeof value === 'string' ? value : t(value.key, value.vars);
}

export class LocalizedError extends Error {
  constructor(key, vars) {
    super(t(key, vars));
    this.translation = message(key, vars);
  }
}

export const errorMessage = (error) => error instanceof LocalizedError
  ? error.translation
  : error instanceof Error ? error.message : String(error);

export function setLocale(id) {
  if (bundles[id]) current = id;
  return current;
}

// 首次进入：本地存储优先，否则默认简中。
export function initLocale() {
  let stored;
  try { stored = localStorage.getItem(STORAGE_KEY); } catch { /* optional */ }
  return setLocale(bundles[stored] ? stored : defaultLocale);
}

export function persistLocale(id) {
  try { localStorage.setItem(STORAGE_KEY, id); } catch { /* optional */ }
}

export function applyHtmlLang(root = document.documentElement) {
  root.setAttribute('lang', localeHtmlLang(current));
}

// 把 data-i18n（文本）与 data-i18n-attr（属性，形如 title:shared.langTip;aria-label:x）刷到 DOM。
export function applyDom(root = document) {
  for (const node of root.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n);
  for (const node of root.querySelectorAll('[data-i18n-attr]')) {
    for (const pair of node.dataset.i18nAttr.split(';')) {
      const [attr, key] = pair.split(':').map((part) => part.trim());
      if (attr && key) node.setAttribute(attr, t(key));
    }
  }
}
