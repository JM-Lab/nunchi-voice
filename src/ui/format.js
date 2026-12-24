export const MIDDLE_DOT = ' · ';

export function secondsText(milliseconds, translate, digits = 2) {
  return typeof milliseconds === 'number' ? translate('format.seconds', { value: (milliseconds / 1000).toFixed(digits) }) : null;
}

export function messageText(message, translate) {
  return translate.has(message) ? translate(message) : message;
}

export function dollarsText(amount) {
  return typeof amount === 'number' ? `$${amount.toFixed(4)}` : null;
}
