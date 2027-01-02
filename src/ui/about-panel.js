import { element } from './dom.js';
import { iconButton } from './icons.js';

function externalLink(href, text) {
  return element('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
}

export function renderAboutPanel(container, { translate, repositoryUrl, licenseName, freeKeyUrl, onClose }) {
  container.replaceChildren(
    element('div', { className: 'about-head' }, [
      element('h2', {}, () => translate('about.title')),
      iconButton('close', () => translate('control.close'), { onClick: onClose }),
    ]),
    element('p', {}, () => translate('about.summary')),
    element('ul', {}, [
      element('li', {}, [() => translate('about.openSource', { license: licenseName }), ' ', externalLink(repositoryUrl, () => translate('about.source'))]),
      element('li', {}, [() => translate('about.byAi'), ' ', externalLink(`${repositoryUrl}/issues`, () => translate('about.issues'))]),
      element('li', {}, () => translate('about.privacy')),
      freeKeyUrl ? element('li', {}, [() => translate('about.freeStart'), ' ', externalLink(freeKeyUrl, () => translate('about.freeKey'))]) : null,
    ]),
  );
}
