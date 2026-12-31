import { element } from './dom.js';

const DOWNLOAD_START_MS = 10_000;

export function saveFile({ name, type, text }) {
  const address = URL.createObjectURL(new Blob([text], { type }));
  element('a', { href: address, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(address), DOWNLOAD_START_MS);
}
