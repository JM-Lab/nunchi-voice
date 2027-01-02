import { createTranslator } from '../i18n/index.js';
import { DARK_SCHEME_QUERY, THEMES } from '../lib/layout.js';
import { LICENSE_NAME, REPOSITORY_URL } from '../lib/meta.js';
import { renderAboutPanel } from '../ui/about-panel.js';
import { element, setWords } from '../ui/dom.js';
import { labelWithIcon } from '../ui/icons.js';
import { live, say } from '../ui/words.js';

const TAB_ICONS = { settings: 'sliders', conversation: 'chat', debug: 'activity' };

export function createFrame({
  parts,
  translate,
  languages,
  strings,
  preferences,
  hostTheme,
  aboutShown,
  freeKeyUrl,
  onLanguageChange,
  onThemeChange,
  listening,
}) {
  let theme = preferences.read('theme', THEMES) ?? (THEMES.includes(hostTheme) ? hostTheme : null);

  function shownTheme() {
    return theme ?? (globalThis.matchMedia?.(DARK_SCHEME_QUERY).matches ? 'dark' : 'light');
  }

  function nextLanguage() {
    return languages[(languages.indexOf(translate.language) + 1) % languages.length];
  }

  function renderTheme() {
    const dark = shownTheme() === 'dark';
    const label = () => translate(dark ? 'theme.toLight' : 'theme.toDark');
    if (theme) parts.scope.dataset.theme = theme;
    parts.themeToggle.replaceChildren(...labelWithIcon(dark ? 'sun' : 'moon', label, { textHidden: true }));
    setWords(parts.themeToggle, 'title', label);
    onThemeChange(shownTheme());
  }

  function toggleTheme() {
    theme = shownTheme() === 'dark' ? 'light' : 'dark';
    preferences.write('theme', theme);
    renderTheme();
  }

  function switchLanguage() {
    const language = nextLanguage();
    preferences.write('language', language);
    onLanguageChange(language);
  }

  function setAboutOpen(open) {
    parts.about.hidden = !open;
    parts.aboutToggle.setAttribute('aria-expanded', String(open));
  }

  function selectTab(tab) {
    parts.panels.dataset.activeTab = tab;
    for (const button of parts.tabs.querySelectorAll('button')) button.setAttribute('aria-selected', String(button.dataset.tab === tab));
  }

  function renderLanguageToggle() {
    const nextLanguageName = () => createTranslator(nextLanguage(), strings)('language.name');
    parts.languageToggle.replaceChildren(...labelWithIcon('globe', nextLanguageName));
    setWords(parts.languageToggle, 'title', nextLanguageName);
    parts.languageToggle.hidden = languages.length < 2;
  }

  function renderTabs() {
    parts.tabs.replaceChildren(
      ...Object.entries(TAB_ICONS).map(([tab, iconName]) =>
        element(
          'button',
          {
            type: 'button',
            role: 'tab',
            dataset: { tab },
            onClick: () => selectTab(tab),
          },
          labelWithIcon(iconName, () => translate(`tab.${tab}`)),
        ),
      ),
    );
  }

  function render() {
    live(parts.scope, 'lang', () => {
      parts.scope.lang = translate.language;
    });
    say(parts.title, () => translate('app.title'));
    parts.aboutToggle.replaceChildren(...labelWithIcon('info', () => translate('about.toggle'), { textHidden: true }));
    setWords(parts.aboutToggle, 'title', () => translate('about.toggle'));
    parts.aboutToggle.hidden = !aboutShown;
    renderLanguageToggle();
    renderTabs();
    renderAboutPanel(parts.about, { translate, repositoryUrl: REPOSITORY_URL, licenseName: LICENSE_NAME, freeKeyUrl, onClose: () => setAboutOpen(false) });
    renderTheme();
  }

  parts.themeToggle.addEventListener('click', toggleTheme);
  parts.languageToggle.addEventListener('click', switchLanguage);
  parts.aboutToggle.addEventListener('click', () => setAboutOpen(parts.about.hidden));
  globalThis.matchMedia?.(DARK_SCHEME_QUERY).addEventListener?.('change', renderTheme, listening);

  return {
    render,
    selectTab,
    setAboutOpen,
  };
}
