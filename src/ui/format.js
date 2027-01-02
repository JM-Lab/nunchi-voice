import { isPartialCost } from '../lib/cost.js';

export const MIDDLE_DOT = ' · ';
const MINUTE_SECONDS = 60;
const HOUR_MINUTES = 60;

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

export function durationText(durationMs, translate) {
  const totalSeconds = Math.round(durationMs / 1000);
  const minutes = Math.floor(totalSeconds / MINUTE_SECONDS);
  const seconds = totalSeconds % MINUTE_SECONDS;
  return minutes ? translate('history.minutes', { minutes, seconds }) : translate('history.seconds', { seconds });
}

export function timeText(seconds, translate) {
  if (seconds === null) return null;
  const minutes = Math.floor(seconds / MINUTE_SECONDS);
  if (minutes < HOUR_MINUTES) return durationText(seconds * 1000, translate);
  return translate('usage.hours', { hours: Math.floor(minutes / HOUR_MINUTES), minutes: minutes % HOUR_MINUTES });
}

export function tokensText(tokens) {
  return tokens === null ? null : countText(tokens);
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
