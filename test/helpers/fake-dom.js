const READING_TIME_MS = 1000;

class FakeNode {
  constructor() {
    this.parentNode = null;
    this.childNodes = [];
  }

  get textContent() {
    return this.childNodes.map((child) => child.textContent).join('');
  }

  set textContent(text) {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    if (text !== '' && text !== null && text !== undefined) this.append(String(text));
  }

  append(...children) {
    for (const child of children) {
      const node = child instanceof FakeNode ? child : new FakeText(String(child));
      node.remove();
      node.parentNode = this;
      this.childNodes.push(node);
    }
  }

  replaceChildren(...children) {
    this.textContent = '';
    this.append(...children);
  }

  before(...nodes) {
    if (!this.parentNode) return;
    const siblings = this.parentNode.childNodes;
    for (const node of nodes) {
      const inserted = node instanceof FakeNode ? node : new FakeText(String(node));
      inserted.remove();
      inserted.parentNode = this.parentNode;
      siblings.splice(siblings.indexOf(this), 0, inserted);
    }
  }

  remove() {
    if (!this.parentNode) return;
    const siblings = this.parentNode.childNodes;
    siblings.splice(siblings.indexOf(this), 1);
    this.parentNode = null;
  }

  getRootNode() {
    return this.parentNode ? this.parentNode.getRootNode() : this;
  }

  contains(other) {
    for (let node = other; node; node = node.parentNode) if (node === this) return true;
    return false;
  }
}

class FakeText extends FakeNode {
  constructor(text) {
    super();
    this.text = text;
  }

  get textContent() {
    return this.text;
  }

  set textContent(text) {
    this.text = String(text);
  }
}

class FakeClassList {
  constructor(element) {
    this.element = element;
  }

  names() {
    return this.element.className.split(/\s+/).filter(Boolean);
  }

  add(...names) {
    this.element.className = [...new Set([...this.names(), ...names])].join(' ');
  }

  remove(...names) {
    this.element.className = this.names()
      .filter((name) => !names.includes(name))
      .join(' ');
  }

  contains(name) {
    return this.names().includes(name);
  }

  toggle(name, force = !this.contains(name)) {
    if (force) this.add(name);
    else this.remove(name);
    return force;
  }
}

const PROPERTY_DEFAULTS = {
  id: '',
  className: '',
  title: '',
  value: '',
  checked: false,
  selected: false,
  hidden: false,
  disabled: false,
  open: false,
  type: '',
  placeholder: '',
  rows: 0,
  min: '',
  max: '',
  step: '',
  label: '',
  autocomplete: '',
  scrollTop: 0,
  popover: null,
  popoverTargetElement: null,
  popoverTargetAction: 'toggle',
  width: 0,
  height: 0,
  clientWidth: 300,
  clientHeight: 48,
};

function createCanvasContext() {
  const calls = [];
  const recorded = (name) => () => {
    calls.push(name);
    return name === 'createRadialGradient' ? { addColorStop() {} } : undefined;
  };
  return new Proxy(
    { calls },
    {
      get: (target, name) => (name in target || typeof name === 'symbol' ? target[name] : recorded(name)),
    },
  );
}

class FakeElement extends FakeNode {
  constructor(tagName) {
    super();
    this.tagName = tagName.toUpperCase();
    Object.assign(this, PROPERTY_DEFAULTS);
    this.attributes = new Map();
    this.listeners = new Map();
    this.dataset = {};
    this.style = {
      setProperty(name, value) {
        this[name] = value;
      },
    };
    this.classList = new FakeClassList(this);
  }

  showModal() {
    this.open = true;
  }

  close() {
    this.open = false;
    this.dispatch('close');
  }

  showPopover() {
    this.popoverShown = true;
  }

  hidePopover() {
    this.popoverShown = false;
  }

  getBoundingClientRect() {
    return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, ...this.box };
  }

  focus() {
    this.getRootNode().activeElement = this;
  }

  getContext() {
    this.context ??= createCanvasContext();
    return this.context;
  }

  get children() {
    return this.childNodes.filter((child) => child instanceof FakeElement);
  }

  get scrollHeight() {
    return this.childNodes.length * 100;
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    if (name === 'class') this.className = String(value);
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  addEventListener(eventName, listener) {
    if (!this.listeners.has(eventName)) this.listeners.set(eventName, []);
    this.listeners.get(eventName).push(listener);
  }

  dispatch(eventName, eventFields = {}) {
    const event = { type: eventName, target: this, timeStamp: performance.now() + READING_TIME_MS, preventDefault() {}, ...eventFields };
    for (const listener of this.listeners.get(eventName) ?? []) listener(event);
    return event;
  }

  descendants() {
    return this.children.flatMap((child) => [child, ...child.descendants()]);
  }

  matches(selector) {
    if (selector.startsWith('#')) return this.id === selector.slice(1);
    if (selector.startsWith('.'))
      return selector
        .slice(1)
        .split('.')
        .every((name) => this.classList.contains(name));
    if (selector.startsWith('[data-')) return selector.slice('[data-'.length, -1) in this.dataset;
    return this.tagName === selector.toUpperCase();
  }

  querySelectorAll(selector) {
    return this.descendants().filter((node) => node.matches(selector));
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

export function installFakeDom() {
  const body = new FakeElement('body');
  const documentListeners = new Map();
  const fakeDocument = {
    body,
    addEventListener: (eventName, listener) => documentListeners.set(eventName, [...(documentListeners.get(eventName) ?? []), listener]),
    removeEventListener: (eventName, listener) =>
      documentListeners.set(
        eventName,
        (documentListeners.get(eventName) ?? []).filter((known) => known !== listener),
      ),
    documentElement: new FakeElement('html'),
    title: '',
    createElement: (tagName) => new FakeElement(tagName),
    createTextNode: (text) => new FakeText(text),
    createElementNS: (namespace, tagName) => new FakeElement(tagName),
    getElementById: (id) => body.querySelector(`#${id}`),
  };
  globalThis.Node = FakeNode;
  globalThis.document = fakeDocument;
  return {
    body,
    dispatchDocument: (eventName, eventFields = {}) => {
      for (const listener of documentListeners.get(eventName) ?? []) listener({ type: eventName, ...eventFields });
    },
    element: (tagName) => new FakeElement(tagName),
    container: (tagName = 'div') => {
      const node = new FakeElement(tagName);
      body.append(node);
      return node;
    },
    shadowHost: () => {
      const host = new FakeElement('div');
      host.shadowRoot = null;
      host.attachShadow = ({ mode }) => {
        host.shadowRoot = Object.assign(new FakeElement('shadow-root'), { mode, host });
        return host.shadowRoot;
      };
      body.append(host);
      return host;
    },
  };
}

export function texts(root, selector) {
  return root.querySelectorAll(selector).map((node) => node.textContent);
}

export function findByText(root, selector, text) {
  return root.querySelectorAll(selector).find((node) => node.textContent === text) ?? null;
}
