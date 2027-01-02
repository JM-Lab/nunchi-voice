import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { element, setWords } from '../src/ui/dom.js';
import { createDateFormat } from '../src/ui/format.js';
import { onRewrite, rewrite, say } from '../src/ui/words.js';
import { installFakeDom } from './helpers/fake-dom.js';

installFakeDom();

test('words given as functions are written again in place, in every kind of spot', () => {
  const translate = createTranslator('en');
  const words = () => translate('control.close');
  const button = element('button', { title: words, 'aria-label': words }, [words, ' ', element('b', {}, 'x')]);
  const [text, , bold] = button.childNodes;
  translate.speak('ko');
  assert.equal(button.textContent, 'Close x');
  rewrite(button);
  const inKorean = createTranslator('ko')('control.close');
  assert.deepEqual([button.title, button.getAttribute('aria-label'), button.textContent], [inKorean, inKorean, `${inKorean} x`]);
  assert.deepEqual([button.childNodes[0], button.childNodes[2]], [text, bold], 'the nodes are the same ones');
});

test('words that were replaced, by a text or by nothing, are not written again', () => {
  const node = element('p', { title: () => 'old title' });
  say(node, () => 'old');
  say(node, 'typed by a server');
  setWords(node, 'title', 'plain');
  let writes = 0;
  onRewrite(node, 'screen', () => (writes += 1));
  onRewrite(node, 'screen', null);
  rewrite(node);
  assert.deepEqual([node.textContent, node.title, writes], ['typed by a server', 'plain', 0]);
});

test('dates follow the language of the translator', () => {
  const translate = createTranslator('en');
  const formatDate = createDateFormat(translate);
  const date = '2027-01-02T03:04:00';
  assert.match(formatDate(date), /Jan/);
  translate.speak('ko');
  assert.doesNotMatch(formatDate(date), /Jan/);
});
