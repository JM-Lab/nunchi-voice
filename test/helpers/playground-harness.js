import { findByText, texts } from './fake-dom.js';
import { createMemoryStorage, settle } from './fake-browser.js';
import { createFakeIndexedDB, recordsIn } from './fake-indexed-db.js';

export const OPENAI_KEY = 'sk-proj-integration-test-key-0123456789';
export const GOOGLE_KEY = 'AIzaIntegrationTestKey0123456789abcdef';
const SECRETS = [OPENAI_KEY, GOOGLE_KEY];

export function mountForTest(browser, mountPlayground, { inShadowRoot = false, ...options } = {}) {
  const outer = inShadowRoot ? browser.dom.shadowHost() : browser.dom.container();
  const localStorage = options.localStorage ?? createMemoryStorage();
  const sessionStorage = options.sessionStorage ?? createMemoryStorage();
  const { indexedDB = createFakeIndexedDB() } = options;
  const fromHost = { ended: [], changes: [] };
  const playground = mountPlayground(outer, {
    language: 'en',
    onSessionEnd: (record) => fromHost.ended.push(record),
    onSettingsChange: (snapshot) => fromHost.changes.push(snapshot),
    ...options,
    localStorage,
    sessionStorage,
    indexedDB,
  });
  const host = outer.shadowRoot ?? outer;
  const part = (name) => host.descendants().find((node) => node.getAttribute('part') === name) ?? null;
  const field = (name) => host.descendants().find((node) => node.id.endsWith(`-${name}`)) ?? null;
  const conversation = () => part('conversation');

  function choose(name, value) {
    field(name).dispatch('change', { target: { value } });
  }

  function typeKey(value) {
    field('key-input').value = value;
    findByText(part('key-dialog'), 'button', 'Save').dispatch('click');
  }

  function say(text) {
    const form = conversation().querySelector('form');
    form.querySelector('input').value = text;
    form.dispatch('submit');
  }

  return {
    outer,
    host,
    playground,
    fromHost,
    localStorage,
    sessionStorage,
    indexedDB,
    part,
    field,
    choose,
    typeKey,
    say,
    pressSession: () => part('session-toggle').dispatch('click'),
    chooseDemo: () => part('connection-switch').querySelectorAll('button')[1].dispatch('click'),
    sessionState: () => part('session-state').dataset.state,
    sessionButton: () => part('session-toggle').textContent,
    isRunning: () => part('session-toggle').dataset.active === 'true',
    bubbles: (role) => texts(conversation(), `.bubble.${role}`).length,
    bubbleTexts: (role) =>
      conversation()
        .querySelectorAll(`.bubble.${role}`)
        .map((bubble) => bubble.querySelector('.text').textContent),
    notes: () => texts(conversation(), '.system-note'),
    tags: () => texts(conversation(), '.tag'),
    idleHint: () => conversation().querySelector('.empty')?.textContent ?? null,
    logTypes: () => texts(part('event-log'), '.log-type'),
    metric: (index) => texts(part('metrics'), 'dd')[index],
    storedRecords: async () => {
      await settle();
      return recordsIn(indexedDB);
    },
    storedUsage: async () => {
      await settle();
      return indexedDB.rowsOf('nunchi-voice-usage', 'usage');
    },
    everythingKept: async () => {
      await settle();
      return `${localStorage.dump()} ${indexedDB.dump()} ${JSON.stringify(fromHost)} ${JSON.stringify(texts(part('event-log'), 'li'))} ${JSON.stringify(texts(conversation(), '.system-note'))}`;
    },
  };
}

export function secretsIn(text) {
  return SECRETS.filter((secret) => text.includes(secret));
}

export async function untilReady(page, connect) {
  await settle(5);
  connect();
  if (page.sessionState() !== 'ready') throw new Error(`the session is ${page.sessionState()}, not ready`);
}

export const METRIC = {
  connect: 0,
  lastLatency: 1,
  averageLatency: 2,
  firstTranscript: 3,
  botTurns: 4,
  interruptions: 5,
  sessionTime: 6,
  contextRatio: 7,
  cost: 8,
};
