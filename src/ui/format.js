import { isPartialCost } from '../lib/cost.js';

export const MIDDLE_DOT = ' · ';

export function createDateFormat(translate) {
  let formatter = null;
  let language = null;
  return (isoDate) => {
    if (language !== translate.language) {
      language = translate.language;
      formatter = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' });
    }
    return formatter.format(new Date(isoDate));
  };
}

export function secondsText(milliseconds, translate, digits = 2) {
  return typeof milliseconds === 'number' ? translate('format.seconds', { value: (milliseconds / 1000).toFixed(digits) }) : null;
}

export function countText(count) {
  return Math.round(count).toLocaleString('en-US');
}

export function messageText(message, translate) {
  return translate.has(message) ? translate(message) : message;
}

export function dollarsText({ dollars, isPartial }, translate) {
  if (typeof dollars !== 'number') return null;
  const amount = dollars === 0 ? '$0.00' : `$${dollars.toFixed(4)}`;
  return isPartial ? translate('format.atLeast', { amount }) : amount;
}

export function costText({ dollars, parts }, translate) {
  return dollarsText({ dollars, isPartial: isPartialCost(dollars, parts) }, translate);
}
