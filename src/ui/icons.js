import { element } from './dom.js';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const CIRCLE = 'M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17z';
const SPEAKER_BODY = 'M4 9.5h3l4.5-4v13l-4.5-4H4z';
const MIC_PATHS = ['M12 3.5a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3z', 'M5.5 11.5a6.5 6.5 0 0 0 13 0', 'M12 18v2.5', 'M8.5 20.5h7'];

const ICONS = {
  rings: {
    paths: [
      'M12 9.4a2.6 2.6 0 1 0 0 5.2a2.6 2.6 0 1 0 0-5.2z',
      'M16.83 7.95A6.3 6.3 0 1 1 5.94 10.26',
      'M15.42 21.4A10 10 0 0 1 2 12.17',
      'M8.25 2.73A10 10 0 0 1 20.48 6.7',
    ],
  },
  play: { paths: ['M9 6.5v11l8.5-5.5z'], filled: true },
  stop: { paths: ['M8 8h8v8H8z'], filled: true },
  speaker: { paths: [SPEAKER_BODY, 'M15.5 9.2a4 4 0 0 1 0 5.6', 'M18.2 6.5a7.8 7.8 0 0 1 0 11'] },
  speakerOff: { paths: [SPEAKER_BODY, 'M16 9.5l5 5', 'M21 9.5l-5 5'] },
  mic: { paths: MIC_PATHS },
  micOff: { paths: [...MIC_PATHS, 'M4.5 4.5l15 15'] },
  info: { paths: [CIRCLE, 'M12 11v5.5', 'M12 7.8v.2'] },
  globe: { paths: [CIRCLE, 'M3.5 12h17', 'M12 3.5c2.3 2.3 3.5 5.1 3.5 8.5s-1.2 6.2-3.5 8.5c-2.3-2.3-3.5-5.1-3.5-8.5s1.2-6.2 3.5-8.5z'] },
  bolt: { paths: ['M13 3.5L5.5 13.5H11l-1 7l8-10.5h-5.5z'] },
  playCircle: { paths: [CIRCLE, 'M10 8.6v6.8l5.6-3.4z'] },
  sliders: { paths: ['M4 7h8', 'M16 7h4', 'M4 17h4', 'M12 17h8', 'M14 5a2 2 0 1 0 0 4a2 2 0 1 0 0-4z', 'M10 15a2 2 0 1 0 0 4a2 2 0 1 0 0-4z'] },
  chat: { paths: ['M5.5 5h13A1.5 1.5 0 0 1 20 6.5v8a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 3.5V16h-1A1.5 1.5 0 0 1 4 14.5v-8A1.5 1.5 0 0 1 5.5 5z'] },
  activity: { paths: ['M3 12h4l2.5-6l4 12l2.5-6H21'] },
  send: { paths: ['M20.5 3.5L3.5 10.5l6.5 3l3 6.5z', 'M10 13.5l10.5-10'] },
  copy: { paths: ['M9 9h10.5v10.5H9z', 'M15 5.5V4.5H4.5V15h1'] },
  trash: { paths: ['M4.5 7h15', 'M9.5 7V4.5h5V7', 'M6.5 7l1 12.5h9l1-12.5', 'M10.3 10.5v5.5', 'M13.7 10.5v5.5'] },
  save: { paths: ['M5 4.5h10.5L19 8v11.5H5z', 'M8.5 4.5V9h6V4.5', 'M8.5 19.5v-6h7v6'] },
  key: { paths: ['M7.5 8.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z', 'M11 12h9.5', 'M17.5 12v3', 'M20.5 12v2.5'] },
  lock: { paths: ['M6 11h12v9H6z', 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3', 'M12 14.5v2'] },
  plug: { paths: ['M9 3.5v4.5', 'M15 3.5v4.5', 'M6.5 8h11v3a5.5 5.5 0 0 1-11 0z', 'M12 16.5v4'] },
  wrench: { paths: ['M15.2 4.2a4.8 4.8 0 0 0-5.9 6.2L4 15.7a2 2 0 0 0 0 2.8l1.5 1.5a2 2 0 0 0 2.8 0l5.3-5.3a4.8 4.8 0 0 0 6.2-5.9l-3 3l-3.2-1.4l-1.4-3.2z'] },
  eye: {
    paths: ['M2.5 12c2.6-4.3 5.8-6.5 9.5-6.5s6.9 2.2 9.5 6.5c-2.6 4.3-5.8 6.5-9.5 6.5s-6.9-2.2-9.5-6.5z', 'M12 9.2a2.8 2.8 0 1 0 0 5.6a2.8 2.8 0 1 0 0-5.6z'],
  },
  pencil: { paths: ['M4.5 19.5l1-4.5L16.5 4l3.5 3.5L9 18.5z', 'M14 6.5l3.5 3.5'] },
  check: { paths: ['M5 12.5l4.5 4.5L19 7.5'] },
  back: { paths: ['M19 12H5.5', 'M11 6l-6 6l6 6'] },
  close: { paths: ['M6.5 6.5l11 11', 'M17.5 6.5l-11 11'] },
  chart: { paths: ['M4 20h16', 'M7 16.5v-5', 'M12 16.5v-11', 'M17 16.5v-8'] },
  clock: { paths: [CIRCLE, 'M12 7.5V12l3 2'] },
  panels: { paths: ['M4 5.5h16v13H4z', 'M9.5 5.5v13', 'M14.5 5.5v13'] },
  captions: { paths: ['M3.5 6h17v12h-17z', 'M10.5 10.2a2.2 2.2 0 1 0 0 3.6', 'M16.5 10.2a2.2 2.2 0 1 0 0 3.6'] },
  share: { paths: ['M12 15V3.5', 'M8 7l4-3.5L16 7', 'M8 10.5H5.5v9.5h13v-9.5H16'] },
  plus: { paths: ['M12 5v14', 'M5 12h14'] },
  refresh: { paths: ['M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9', 'M19.5 4v5h-5'] },
  skip: { paths: ['M6 6.5v11l8-5.5z', 'M17.5 6.5v11'] },
  keyboard: { paths: ['M3 7h18v10H3z', 'M7 10.5v.1', 'M11 10.5v.1', 'M15 10.5v.1', 'M8 14h8'] },
  columns: { paths: ['M4 5h4.5v14H4z', 'M9.8 5h4.5v14H9.8z', 'M15.5 5H20v14h-4.5z'] },
  sun: {
    paths: [
      'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z',
      'M12 2.5v2',
      'M12 19.5v2',
      'M2.5 12h2',
      'M19.5 12h2',
      'M5.3 5.3l1.4 1.4',
      'M17.3 17.3l1.4 1.4',
      'M5.3 18.7l1.4-1.4',
      'M17.3 6.7l1.4-1.4',
    ],
  },
  moon: { paths: ['M20 14.5A8.5 8.5 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z'] },
};

export const ICON_NAMES = Object.keys(ICONS);

export function icon(name) {
  const { paths, filled = false } = ICONS[name];
  const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
  svg.setAttribute('class', filled ? 'icon filled' : 'icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.dataset.icon = name;
  for (const pathData of paths) {
    const path = document.createElementNS(SVG_NAMESPACE, 'path');
    path.setAttribute('d', pathData);
    svg.append(path);
  }
  return svg;
}

export function labelWithIcon(iconName, text, { textHidden = false } = {}) {
  return [icon(iconName), element('span', { className: textHidden ? 'visually-hidden' : 'button-text' }, text)];
}

export function iconButton(iconName, label, properties = {}) {
  return element(
    'button',
    { type: 'button', className: 'ghost icon-button', title: label, ...properties },
    labelWithIcon(iconName, label, { textHidden: true }),
  );
}
