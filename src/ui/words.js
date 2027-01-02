const writersOf = new WeakMap();

export const wordsOf = (words) => (typeof words === 'function' ? words() : words);

export function onRewrite(node, slot, write) {
  const writers = writersOf.get(node) ?? new Map();
  if (write) writersOf.set(node, writers.set(slot, write));
  else writers.delete(slot);
}

export function live(node, slot, write) {
  onRewrite(node, slot, write);
  write();
}

export function liveText(words) {
  const node = document.createTextNode('');
  live(node, 'text', () => {
    node.textContent = words();
  });
  return node;
}

export function say(element, words) {
  if (typeof words === 'function') element.replaceChildren(liveText(words));
  else element.textContent = words;
}

export function rewrite(root) {
  const withDescendants = (node) => [node, ...[...node.childNodes].flatMap(withDescendants)];
  for (const node of withDescendants(root)) for (const write of [...(writersOf.get(node)?.values() ?? [])]) write();
}
