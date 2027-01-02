import { loadFromInspector } from './inspector.js';
import { codedError } from './values.js';

const OFFICIAL_REGISTRY_URL = 'https://registry.modelcontextprotocol.io/v0.1/servers';
const NOT_FOUND = 404;

async function readEntry(name, registryUrl) {
  const response = await fetch(`${registryUrl}/${encodeURIComponent(name)}/versions/latest`).catch(() => null);
  if (response?.status === NOT_FOUND) throw codedError('NOT_LISTED', 'The registry has no server with this name.');
  const entry = response?.ok ? await response.json().catch(() => null) : null;
  if (!entry) throw codedError('NO_REGISTRY', 'The registry did not answer.');
  return entry;
}

export async function findInRegistry({ loadInspector, name, registryUrl }) {
  const [registryCard, isActive, entry] = await Promise.all([
    loadFromInspector(loadInspector, 'registryCard'),
    loadFromInspector(loadInspector, 'isActive'),
    readEntry(name, registryUrl ?? OFFICIAL_REGISTRY_URL),
  ]);
  if (!isActive(entry)) throw codedError('RETIRED', 'The publisher has retired this server.');
  const card = registryCard(entry.server ?? entry);
  if (!card) throw codedError('NO_ADDRESS', 'The registry lists no address a browser can reach.');
  return { name: card.name, url: new URL(card.url).href, headerNames: (card.needs ?? []).map((need) => need.name) };
}
