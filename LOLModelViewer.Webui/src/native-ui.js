import { getLocale, t } from './i18n.js';

// 原生壳不解析 YAML：界面文案由网页按当前语言组织后经消息桥下发。
function nativeLabels() {
  return {
    clientInfo: t('shared.clientInfo'),
    clientInfoTitle: t('shared.clientInfoTitle'),
    library: t('shared.library'),
    champions: t('shared.champions'),
    sourceNone: t('web.sourceNone'),
    countNone: t('web.countNone'),
    filterPlaceholder: t('web.filterPlaceholder'),
    skin: t('shared.skin'),
    viewMode: t('shared.viewMode'),
    modeColor: t('shared.modeColor'),
    modeWhite: t('shared.modeWhite'),
    modeWire: t('shared.modeWire'),
    modeTripleX: t('shared.modeTripleX'),
    modeTripleY: t('shared.modeTripleY'),
    poster: t('shared.poster'),
    reset: t('shared.reset'),
    toggleArrows: t('native.toggleArrows'),
    tipArrows: t('native.tipArrows'),
    toggleInvertHorizontal: t('native.toggleInvertHorizontal'),
    tipInvertHorizontal: t('native.tipInvertHorizontal'),
    toggleInvertVertical: t('native.toggleInvertVertical'),
    tipInvertVertical: t('native.tipInvertVertical'),
    modelInfo: t('shared.modelInfo'),
    footer: t('shared.footer'),
    restore: t('shared.restore'),
    chooseDir: t('shared.chooseDir'),
    langButton: t('shared.langButton'),
    about: t('shared.about'),
    aboutVersion: t('shared.aboutVersion'),
    aboutSource: t('shared.aboutSource'),
    aboutFeedback: t('shared.aboutFeedback'),
    starting: t('native.starting'),
    selectedDir: t('native.selectedDir'),
    languageMenuTitle: t('native.languageMenuTitle'),
  };
}

export function connectNativeUi(native, setViewportOption, getSourceState, applyLocale) {
  const get = (id) => document.getElementById(id);
  let scheduled = false;
  let filterEditRevision = 0;
  function sendState() {
    scheduled = false;
    const library = get('library');
    const skin = get('skin');
    const details = get('model-info');
    native.postMessage({
      action: 'ui-state',
      source: get('source').textContent,
      brandStatus: get('brand-idle').textContent,
      ...getSourceState(),
      count: get('library-count').textContent,
      locale: getLocale(),
      labels: nativeLabels(),
      filterEnabled: !get('filter').disabled,
      filterText: get('filter').value,
      filterEditRevision,
      chooseEnabled: !get('choose-dir').disabled,
      restoreEnabled: !get('restore-folder').disabled,
      selectedChampion: library.querySelector('[aria-current=true]')?.dataset.champion,
      champions: [...library.querySelectorAll('button')].map((button) => ({
        id: button.dataset.champion,
        name: button.querySelector('.champion-name')?.textContent ?? '',
        title: button.querySelector('.alias')?.textContent ?? '',
        portrait: button.dataset.portrait === 'true',
      })),
      skins: [...skin.options].map((option) => ({ id: option.value, name: option.textContent })),
      skin: skin.value,
      skinEnabled: !skin.disabled,
      modelName: get('model-name').textContent,
      modelSkin: get('model-skin').textContent,
      status: get('status').textContent,
      error: get('status').dataset.error === 'true',
      stats: get('stats').textContent,
      detailsVisible: !details.hidden,
      details: get('model-facts').innerText,
      textures: get('texture-list').innerText,
      warnings: get('warning-list').innerText,
      mode: get('view-modes').querySelector('[aria-pressed=true]')?.dataset.mode,
      posterEnabled: !get('poster-toggle').disabled,
      posterVisible: !get('poster').hidden,
      resetEnabled: !get('reset').disabled,
      theme: document.documentElement.dataset.theme,
      themeLabel: get('theme').textContent,
      font: document.documentElement.dataset.font,
      fontLabel: get('font').textContent,
    });
  }
  const schedule = () => {
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(sendState);
    }
  };
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, {
    subtree: true, childList: true, attributes: true, characterData: true,
  });
  observer.observe(document.documentElement, { attributeFilter: ['data-theme', 'data-font'] });
  native.addEventListener('message', ({ data }) => {
    if (data.type !== 'ui-command') return;
    switch (data.command) {
      case 'pick': get('choose-dir').click(); break;
      case 'restore': get('restore-folder').click(); break;
      case 'theme': get('theme').click(); break;
      case 'font': get('font').click(); break;
      case 'language': applyLocale?.(data.value); break;
      case 'reset': get('reset').click(); break;
      case 'poster': get('poster-toggle').click(); break;
      case 'viewport-option': setViewportOption(data.value, data.enabled === true); break;
      case 'filter':
        filterEditRevision = data.filterEditRevision;
        get('filter').value = data.value;
        get('filter').dispatchEvent(new Event('input', { bubbles: true }));
        break;
      case 'champion':
        [...get('library').querySelectorAll('button')].find((button) => button.dataset.champion === data.value)?.click();
        break;
      case 'skin':
        get('skin').value = data.value;
        get('skin').dispatchEvent(new Event('change', { bubbles: true }));
        break;
      case 'mode':
        [...get('view-modes').children].find((button) => button.dataset.mode === data.value)?.click();
        break;
    }
    schedule();
  });
  schedule();
}
