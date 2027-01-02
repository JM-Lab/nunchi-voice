import { element } from './dom.js';
import { iconButton, labelWithIcon } from './icons.js';
import { say } from './words.js';

const BADGE_WORDS = 'Try it by voice with Nunchi Voice';
const BADGES = { large: { file: 'try.svg', width: 300, height: 52 }, small: { file: 'try-small.svg', width: 166, height: 28 } };
const COPIED_NOTE_MS = 2000;
const LEFT_OUT_TEXTS = { onlyHere: 'share.onlyHere', withQuery: 'share.withQuery', tooMany: 'share.tooMany' };

function badgeMarkdown(link, image) {
  return `[![${BADGE_WORDS}](${image})](${link})`;
}

function badgeHtml(link, image, { width, height }) {
  return `<a href="${link.replaceAll('&', '&amp;')}"><img src="${image}" alt="${BADGE_WORDS}" width="${width}" height="${height}"></a>`;
}

export function createShareDialog(dialog, { translate, idFor, badgeUrl, previewUrl, returnFocus }) {
  const titleId = idFor('share-title');
  const linkId = idFor('share-link');
  const contents = element('p', { className: 'share-contents' });
  const leftOut = element('div', {});
  const serverNote = element('p', { className: 'hint' }, () => translate('share.serverNote'));
  const linkField = element('input', { id: linkId, type: 'text', readOnly: true, onFocus: () => linkField.select?.() });
  const preview = element('img', { alt: BADGE_WORDS });
  const copyState = element('p', { className: 'hint', role: 'status', 'aria-live': 'polite' });
  const sizeButtons = Object.keys(BADGES).map((size) =>
    element('button', { type: 'button', dataset: { size }, onClick: () => chooseSize(size) }, () => translate(`share.size.${size}`)),
  );
  let chosenSize = 'large';
  let noteTimer = null;

  function chooseSize(size) {
    chosenSize = size;
    const { file, width, height } = BADGES[size];
    Object.assign(preview, { src: `${previewUrl}${file}`, width, height });
    for (const button of sizeButtons) button.setAttribute('aria-pressed', String(button.dataset.size === size));
  }

  async function copy(text) {
    const isCopied = await (navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('No clipboard'))).then(
      () => true,
      () => false,
    );
    say(copyState, () => translate(isCopied ? 'log.copied' : 'share.copyFailed'));
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => say(copyState, ''), COPIED_NOTE_MS);
  }

  function copyButton(labelKey, textOf) {
    return element(
      'button',
      { type: 'button', dataset: { copies: labelKey }, onClick: () => copy(textOf()) },
      labelWithIcon('copy', () => translate(labelKey)),
    );
  }

  const badgeImage = () => `${badgeUrl}${BADGES[chosenSize].file}`;
  const copyLink = copyButton('share.copyLink', () => linkField.value);
  copyLink.className = 'primary';

  function close() {
    if (dialog.open) dialog.close();
  }

  function open({ link, modelLine, servers, notShared }) {
    linkField.value = link;
    contents.textContent = [modelLine, ...servers.map((server) => server.label)].join(' + ');
    serverNote.hidden = !servers.length;
    const reasons = Object.entries(LEFT_OUT_TEXTS).filter(([reason]) => notShared[reason].length);
    leftOut.replaceChildren(
      ...reasons.map(([reason, textKey]) =>
        element('p', { className: 'hint strong' }, () => translate(textKey, { names: notShared[reason].map((server) => server.label).join(', ') })),
      ),
    );
    say(copyState, '');
    if (!dialog.open) dialog.showModal();
    copyLink.focus?.();
  }

  dialog.setAttribute('aria-labelledby', titleId);
  dialog.replaceChildren(
    element('div', { className: 'share-head' }, [
      element('h2', { id: titleId }, () => translate('share.title')),
      iconButton('close', () => translate('control.close'), { onClick: close }),
    ]),
    contents,
    leftOut,
    element('label', { for: linkId }, () => translate('share.link')),
    element('div', { className: 'share-row' }, [linkField, copyLink]),
    serverNote,
    element('div', { className: 'share-badge-head' }, [
      element('span', { className: 'label' }, () => translate('share.badge')),
      element('div', { className: 'segmented', role: 'group', 'aria-label': () => translate('share.size') }, sizeButtons),
    ]),
    element('div', { className: 'share-preview' }, preview),
    element('div', { className: 'share-row' }, [
      copyButton('share.copyMarkdown', () => badgeMarkdown(linkField.value, badgeImage())),
      copyButton('share.copyHtml', () => badgeHtml(linkField.value, badgeImage(), BADGES[chosenSize])),
      copyState,
    ]),
    element('p', { className: 'hint' }, () => translate('share.privacy')),
  );
  dialog.addEventListener('close', () => returnFocus()?.focus?.());
  chooseSize(chosenSize);

  return { open, close, isOpen: () => dialog.open };
}
