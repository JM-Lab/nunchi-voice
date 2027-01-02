import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findByText } from './helpers/fake-dom.js';
import { createMemoryStorage, installFakeBrowser, settle } from './helpers/fake-browser.js';
import { OPENAI_KEY, mountForTest } from './helpers/playground-harness.js';

const browser = installFakeBrowser();
const { mountPlayground, readSetupLink } = await import('../src/nunchi-voice.js');
const SHARE_PAGE = 'https://voice.example.com/nunchi';
const guideButton = (page, name) => page.part(`guide-${name}`);

function mount(context, options) {
  const page = mountForTest(browser, mountPlayground, options);
  context.after(() => page.playground.destroy());
  return page;
}

test('a link opens the live API with its model chosen, asks for the key, and leads to the start', async (context) => {
  const page = mount(context, { setupLink: readSetupLink('?model=gpt-live-1.2') });
  assert.equal(page.playground.getSettings().model, 'gpt-live-1.2');
  assert.equal(page.playground.getSettings().platformId, 'openai');
  assert.equal(page.part('setup-guide').hidden, false);
  assert.equal(page.idleHint(), '', 'the guide says it, so the empty conversation does not');
  guideButton(page, 'key').dispatch('click');
  page.typeKey(OPENAI_KEY);
  assert.equal(guideButton(page, 'key'), null);
  assert.equal(page.isRunning(), false, 'a saved key does not start a session by itself');
  guideButton(page, 'start').dispatch('click');
  assert.equal(page.isRunning(), true);
  assert.equal(page.part('setup-guide').hidden, true);
  assert.ok(!(await page.everythingKept()).includes(OPENAI_KEY));
});

test('a model this page does not have is named, and the chosen one stays', (context) => {
  const page = mount(context, { setupLink: { model: 'gpt-nothing' } });
  assert.ok(page.part('setup-guide').textContent.includes('gpt-nothing'));
  assert.equal(page.playground.getSettings().platformId, 'google');
});

test('the demo and a page without a link show no guide', (context) => {
  const page = mount(context, { setupLink: { model: 'gpt-live-1.2' } });
  page.chooseDemo();
  assert.equal(page.part('setup-guide').hidden, true);
  assert.notEqual(page.idleHint(), '');
  assert.equal(mount(context, {}).part('setup-guide').hidden, true);
});

test('the share window copies a link and a badge of the chosen model, and no key', async (context) => {
  const page = mount(context, { sharePageUrl: SHARE_PAGE, setupLink: { model: 'gpt-live-1.2' }, credentials: { openai: OPENAI_KEY } });
  page.part('share-open').dispatch('click');
  const dialog = page.part('share-dialog');
  assert.equal(dialog.open, true);
  for (const text of ['Copy link', 'Copy Markdown', 'Copy HTML']) findByText(dialog, 'button', text).dispatch('click');
  findByText(dialog, 'button', 'Small').dispatch('click');
  findByText(dialog, 'button', 'Copy Markdown').dispatch('click');
  await settle(5);
  const link = `${SHARE_PAGE}?model=gpt-live-1.2`;
  const badges = 'https://cdn.jsdelivr.net/npm/nunchi-voice@0/dist/badges/';
  const words = 'Try it by voice with Nunchi Voice';
  assert.deepEqual(browser.clipboard, [
    link,
    `[![${words}](${badges}try.svg)](${link})`,
    `<a href="${link}"><img src="${badges}try.svg" alt="${words}" width="300" height="52"></a>`,
    `[![${words}](${badges}try-small.svg)](${link})`,
  ]);
  assert.ok(!browser.clipboard.join().includes(OPENAI_KEY));
});

test('each badge is copied and shown in the README at the size it is drawn', async (context) => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const page = mount(context, { sharePageUrl: SHARE_PAGE });
  page.part('share-open').dispatch('click');
  const dialog = page.part('share-dialog');
  for (const [size, file] of Object.entries({ Large: 'try.svg', Small: 'try-small.svg' })) {
    const drawnSize = read(`src/badges/${file}`).match(/width="\d+" height="\d+"/)[0];
    findByText(dialog, 'button', size).dispatch('click');
    findByText(dialog, 'button', 'Copy HTML').dispatch('click');
    await settle(5);
    assert.ok(browser.clipboard.at(-1).includes(drawnSize), file);
    const shownInReadme = read('README.md').match(new RegExp(`<img src="src/badges/${file}"[^>]*>`))[0];
    assert.ok(shownInReadme.includes(drawnSize), file);
  }
});

test('a page that names no address to share has no share button', (context) => {
  assert.equal(mount(context, {}).part('share-open'), null);
});

test('the setup of a link is still there when a sign-in to its server comes back to the page', (context) => {
  const sessionStorage = createMemoryStorage();
  const features = { tools: false };
  mount(context, { sessionStorage, features, setupLink: { model: 'gpt-live-1.2' } });
  context.after(() => delete globalThis.location);
  globalThis.location = { search: '?code=a&state=b' };
  const page = mount(context, { sessionStorage, features });
  assert.equal(page.playground.getSettings().model, 'gpt-live-1.2');
  assert.equal(page.part('setup-guide').hidden, false);
});
