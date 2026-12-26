import { safeAddress } from './address.js';
import { isPlainObject } from './values.js';

const KEY_PREFIX = 'given:';
const TEXT_DETAILS = ['name', 'desc', 'icon'];
const OBJECT_DETAILS = ['headers', 'timeouts'];

function readGivenServer(candidate, address) {
  const texts = TEXT_DETAILS.filter((name) => typeof candidate[name] === 'string' && candidate[name]);
  const objects = OBJECT_DETAILS.filter((name) => isPlainObject(candidate[name]));
  return {
    name: new URL(candidate.url).host,
    ...Object.fromEntries([...texts, ...objects].map((name) => [name, candidate[name]])),
    key: `${KEY_PREFIX}${address}`,
    url: candidate.url,
  };
}

export function readGivenServers(candidates) {
  const given = new Map();
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    const address = safeAddress(candidate?.url);
    if (address && !given.has(address)) given.set(address, readGivenServer(candidate, address));
  }
  return given;
}
