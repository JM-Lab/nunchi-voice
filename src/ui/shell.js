import { element } from './dom.js';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const BRAND_FLAME = 'M82 11C76 28 94 46 94 72C94 90 79 105 61 105C43 105 28 90 28 72C28 58 39 52 47 42C48 49 53 54 58 56C54 40 65 22 82 11Z';
const BRAND_SPARKLE = 'M30 18Q30 31 43 31Q30 31 30 44Q30 31 17 31Q30 31 30 18Z';

function kebabCase(name) {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

function brandShape(tagName, className, attributes) {
  const shape = document.createElementNS(SVG_NAMESPACE, tagName);
  shape.setAttribute('class', className);
  for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, value);
  return shape;
}

function brandMark() {
  const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
  svg.setAttribute('class', 'brand-mark');
  svg.setAttribute('viewBox', '0 0 120 120');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.append(
    brandShape('rect', 'brand-tile', { width: 120, height: 120, rx: 27 }),
    brandShape('path', 'brand-flame', { d: BRAND_FLAME }),
    brandShape('circle', 'brand-eye', { cx: 61, cy: 73, r: 16 }),
    brandShape('circle', 'brand-pupil', { cx: 66.5, cy: 75, r: 7.5 }),
    brandShape('path', 'brand-flame', { d: BRAND_SPARKLE }),
  );
  return svg;
}

export function createShell(target, { idFor, stylesheetUrl }) {
  const parts = {};
  const part = (name, tagName, properties = {}, children = []) => {
    parts[name] = element(tagName, { id: idFor(name), part: kebabCase(name), ...properties }, children);
    return parts[name];
  };
  const panelsSection = part('panels', 'main', { className: 'layout' }, [
    part('settings', 'aside', { className: 'panel', dataset: { tab: 'settings' } }),
    element('section', { className: 'panel conversation', dataset: { tab: 'conversation' } }, [
      element('div', { className: 'conversation-head' }, [
        part('sessionModel', 'span', { className: 'session-model' }),
        part('sessionCost', 'span', { className: 'session-cost', hidden: true }),
        element('div', { className: 'session-controls' }, [
          part('sessionState', 'span', { className: 'state', role: 'status' }),
          part('soundToggle', 'button', { type: 'button', className: 'ghost icon-button' }),
          part('micToggle', 'button', { type: 'button', className: 'ghost icon-button', hidden: true }),
          part('sessionToggle', 'button', { type: 'button', className: 'primary session-toggle' }),
        ]),
      ]),
      element('div', { className: 'audio-strip' }, [
        part('modelWave', 'div', { className: 'waveform' }),
        part('micWave', 'div', { className: 'waveform mic-wave' }),
      ]),
      part('setupGuide', 'section', { className: 'guide', hidden: true }),
      part('conversation', 'div', { className: 'conversation-body' }),
    ]),
    element('aside', { className: 'panel debug', dataset: { tab: 'debug' } }, [part('metrics', 'div'), part('eventLog', 'div', { className: 'event-log' })]),
  ]);
  panelsSection.dataset.activeTab = 'conversation';
  parts.scope = element('div', { className: 'vap' }, [
    element('header', { className: 'topbar' }, [
      element('div', { className: 'brand' }, [brandMark(), part('title', 'h1')]),
      element('div', { className: 'header-tools' }, [
        part('screenSwitch', 'div', { className: 'segmented screen-switch', role: 'group' }),
        part('connectionSwitch', 'div', { className: 'segmented connection-switch', role: 'group' }),
        part('historyToggle', 'button', { type: 'button', className: 'ghost icon-button', 'aria-expanded': 'false', 'aria-controls': idFor('history') }),
        part('aboutToggle', 'button', { type: 'button', className: 'ghost icon-button', 'aria-expanded': 'false', 'aria-controls': idFor('about') }),
        part('themeToggle', 'button', { type: 'button', className: 'ghost icon-button' }),
        part('languageToggle', 'button', { type: 'button', className: 'ghost collapsible' }),
      ]),
    ]),
    part('about', 'section', { className: 'about', hidden: true }),
    part('modeNotice', 'p', { className: 'notice' }),
    part('tabs', 'nav', { className: 'tabs', role: 'tablist' }),
    panelsSection,
    part('comparison', 'main', { className: 'compare', hidden: true }),
    part('usage', 'main', { className: 'usage', hidden: true }),
    part('history', 'aside', { className: 'drawer', hidden: true }),
    part('voiceMode', 'dialog', { className: 'voice-mode' }),
    part('profileDialog', 'dialog', { className: 'profile-dialog' }),
    part('keyDialog', 'dialog', { className: 'key-dialog' }),
    part('mcpDialog', 'dialog', { className: 'mcp-dialog' }),
    part('shareDialog', 'dialog', { className: 'key-dialog share-dialog' }),
  ]);
  const stylesheet = stylesheetUrl ? element('link', { rel: 'stylesheet', href: stylesheetUrl }) : null;
  target.replaceChildren(...[stylesheet, parts.scope].filter(Boolean));
  return parts;
}
