import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { findByText } from './helpers/fake-dom.js';
import { installFakeBrowser, settle } from './helpers/fake-browser.js';
import { GOOGLE_KEY, mountForTest } from './helpers/playground-harness.js';

const browser = installFakeBrowser();
const { mountPlayground } = await import('../src/nunchi-voice.js');
const inKorean = createTranslator('ko');
const SHOWN = ['title', 'placeholder', 'label'];
const SAID = ['aria-label', 'lang'];
const MEASURED = /\d+(?:[.,:]\d+)*/g;

function wordsIn(node) {
  if (!node.tagName) return [node.textContent.replace(MEASURED, '0')];
  const own = [...SHOWN.map((name) => node[name]), ...SAID.map((name) => node.getAttribute(name))].filter(Boolean);
  return [node.tagName, ...own, ...node.childNodes.flatMap(wordsIn)];
}

const screenButton = (page, index) => page.part('screen-switch').querySelectorAll('button')[index];

async function talkInDemo(page) {
  page.chooseDemo();
  page.pressSession();
  page.say('Hello there');
  await settle(5);
  page.pressSession();
  await settle(10);
}

async function pressScreen(page, index) {
  screenButton(page, index).dispatch('click');
  await settle(20);
}

const WITH_A_LINK = { setupLink: { model: 'gpt-nothing', servers: [{ url: 'https://mcp.example.com/mcp' }] }, sharePageUrl: 'https://voice.example.com/' };

const SITUATIONS = {
  'a page as it opens': async () => {},
  'the demo before its start': async (page) => page.chooseDemo(),
  'a preset being named': async (page) => findByText(page.part('settings'), 'button', page.words('preset.save')).dispatch('click'),
  'the key window with a warning': async (page) => {
    page.pressSession();
    findByText(page.part('key-dialog'), 'button', page.words('key.save')).dispatch('click');
  },
  'the list of records': async (page) => {
    page.part('history-toggle').dispatch('click');
    await settle(5);
  },
  'the voice mode': async (page) => {
    page.chooseDemo();
    page.part('voice-open').dispatch('click');
  },
  'an empty Compare': (page) => pressScreen(page, 1),
  'Compare asked for a question without a profile': async (page) => {
    await pressScreen(page, 1);
    page.part('comparison').querySelector('form').dispatch('submit');
  },
  'an empty Usage': (page) => pressScreen(page, 2),
  'a conversation that is over': async (page) => talkInDemo(page),
  'a conversation opened from the records': async (page) => {
    await talkInDemo(page);
    page.part('history-toggle').dispatch('click');
    await settle(10);
    page.part('history').querySelector('.record-open').dispatch('click');
    await settle(10);
  },
  'Usage with a session open': async (page) => {
    await talkInDemo(page);
    await pressScreen(page, 2);
    page.part('usage').querySelector('.sessions').querySelector('button').dispatch('click');
    await settle(20);
  },
  'a page a link set up, with the share window open': async (page) => page.part('share-open').dispatch('click'),
  'a microphone that cannot be opened': async (page) => {
    page.pressSession();
    page.field('key-input').value = GOOGLE_KEY;
    findByText(page.part('key-dialog'), 'button', page.words('key.save')).dispatch('click');
    await settle(10);
  },
};

for (const [name, prepare] of Object.entries(SITUATIONS)) {
  test(`after the change every word is the one of a page opened in that language: ${name}`, async (context) => {
    const pages = ['en', 'ko'].map((language) => ({
      ...mountForTest(browser, mountPlayground, { language, onSavePreset: () => {}, ...(name.includes('link') ? WITH_A_LINK : {}) }),
      words: createTranslator(language),
    }));
    context.after(() => pages.forEach((page) => page.playground.destroy()));
    await settle(5);
    for (const page of pages) await prepare(page);
    const [changed, opened] = pages;
    assert.notDeepEqual(wordsIn(changed.host), wordsIn(opened.host));
    changed.part('language-toggle').dispatch('click');
    await settle(20);
    assert.deepEqual(wordsIn(changed.host), wordsIn(opened.host));
  });
}

test('a running conversation goes on, and what was said, logged and typed stays where it is', async () => {
  const languages = [];
  const page = mountForTest(browser, mountPlayground, {
    credentials: { google: GOOGLE_KEY },
    initial: { platformId: 'google', model: 'gemini-3.8-live' },
    onLanguageChange: (language) => languages.push(language),
  });
  await settle(5);
  page.chooseDemo();
  page.pressSession();
  page.say('Hello there');
  await settle(5);
  const [bubble] = page.part('conversation').querySelectorAll('.bubble');
  const logged = page.logTypes();
  const input = page.part('conversation').querySelector('form').querySelector('input');
  input.value = 'half typed';
  page.field('field-instructions').value = 'Be brief.';
  page.field('field-instructions').dispatch('input');
  const scope = page.host.querySelector('.vap');
  page.part('language-toggle').dispatch('click');
  assert.deepEqual(languages, ['ko']);
  assert.equal(page.host.querySelector('.vap'), scope);
  assert.equal(page.isRunning(), true);
  assert.equal(page.part('conversation').querySelectorAll('.bubble')[0], bubble);
  assert.equal(bubble.querySelector('.speaker').textContent, inKorean('conversation.you'));
  assert.equal(bubble.querySelector('.text').textContent, 'Hello there');
  assert.deepEqual(page.logTypes().slice(0, logged.length), logged);
  assert.equal(input.value, 'half typed');
  assert.equal(page.field('field-instructions').value, 'Be brief.');
  page.playground.destroy();
});

test('a host changes the language by name, and one the page does not have changes nothing', async () => {
  const languages = [];
  const page = mountForTest(browser, mountPlayground, { onLanguageChange: (language) => languages.push(language) });
  assert.equal(page.playground.setLanguage('fr'), false);
  assert.equal(page.sessionButton(), 'Add key');
  assert.equal(page.playground.setLanguage('ko'), true);
  assert.equal(page.sessionButton(), inKorean('control.addKey'));
  assert.deepEqual(languages, [], 'the host already knows');
  page.playground.destroy();
});
