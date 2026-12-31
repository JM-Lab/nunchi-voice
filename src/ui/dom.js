const ATTRIBUTE_ONLY = new Set(['list', 'for', 'role']);

function applyProperty(node, name, value) {
  if (value === undefined || value === null || value === false) return;
  if (name.startsWith('on') && typeof value === 'function') {
    node.addEventListener(name.slice(2).toLowerCase(), value);
  } else if (name === 'className') {
    node.className = value;
  } else if (name === 'dataset') {
    Object.assign(node.dataset, value);
  } else if (name in node && !ATTRIBUTE_ONLY.has(name)) {
    node[name] = value;
  } else {
    node.setAttribute(name, value === true ? '' : value);
  }
}

export function element(tagName, properties = {}, children = []) {
  const node = document.createElement(tagName);
  for (const [name, value] of Object.entries(properties)) applyProperty(node, name, value);
  for (const child of [children].flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

export function replaceKeepingScroll(container, children) {
  const { scrollTop } = container;
  container.replaceChildren(...children);
  container.scrollTop = scrollTop;
}

export function placeChildren(container, nodes) {
  for (const child of [...container.children]) if (!nodes.includes(child)) child.remove();
  nodes.forEach((node, index) => {
    const standing = container.children[index];
    if (standing === node) return;
    if (standing) standing.before(node);
    else container.append(node);
  });
}
