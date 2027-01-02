import { isPlainObject } from './plain-object.js';

const MODEL = 'model';
const REGISTRY = 'r';
const ADDRESS = 'u';
const MODEL_ID = /^[\w.:/-]{1,100}$/;
const REGISTRY_NAME = /^[A-Za-z0-9.-]+\/[A-Za-z0-9._-]+$/;
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const MAX_SERVERS = 5;
const PRIVATE_NAME = /(?:^|\.)(?:localhost|local|internal|lan|home\.arpa)\.?$|^[^.:]+$/;
const PRIVATE_IPV4 = /^(?:0|10|127)\.|^192\.168\.|^169\.254\.|^172\.(?:1[6-9]|2\d|3[01])\.|^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./;
const PRIVATE_IPV6 = /^\[(?:::|f[cd]|fe[89ab])/;

function readAddress(text) {
  if (typeof text !== 'string' || !text) return '';
  const candidate = SCHEME.test(text) ? text : `https://${text}`;
  if (!URL.canParse(candidate)) return '';
  const address = new URL(candidate);
  if (!['https:', 'http:'].includes(address.protocol) || address.username || address.password) return '';
  address.hash = '';
  return address.href;
}

function readServer(candidate) {
  const { registryName, url } = candidate ?? {};
  if (typeof registryName === 'string' && REGISTRY_NAME.test(registryName)) return { registryName };
  const address = readAddress(url);
  return address ? { url: address } : null;
}

function distinct(servers) {
  const nameOf = ({ registryName, url }) => registryName ?? url;
  return servers.filter((server, index) => servers.findIndex((other) => nameOf(other) === nameOf(server)) === index);
}

export function cleanSetupLink(candidate) {
  if (!isPlainObject(candidate)) return null;
  const model = typeof candidate.model === 'string' && MODEL_ID.test(candidate.model) ? candidate.model : null;
  const candidates = Array.isArray(candidate.servers) ? candidate.servers : [];
  const servers = distinct(candidates.map(readServer).filter(Boolean)).slice(0, MAX_SERVERS);
  return model || servers.length ? { model, servers } : null;
}

export function readSetupLink(query) {
  const values = new URLSearchParams(query);
  const servers = [...values].flatMap(([name, value]) => {
    if (name === REGISTRY) return [{ registryName: value }];
    return name === ADDRESS ? [{ url: value }] : [];
  });
  return cleanSetupLink({ model: values.get(MODEL), servers });
}

function queryValue(text) {
  return encodeURIComponent(text).replace(/%2F/g, '/').replace(/%3A/g, ':').replace(/\(/g, '%28').replace(/\)/g, '%29');
}

export function writeSetupLink(pageUrl, { model, servers }) {
  const page = new URL(pageUrl);
  const pairs = servers.map(({ registryName, url }) =>
    registryName ? `${REGISTRY}=${queryValue(registryName)}` : `${ADDRESS}=${queryValue(url.replace(/^https:\/\//, ''))}`,
  );
  return `${page.origin}${page.pathname}?${[`${MODEL}=${queryValue(model)}`, ...pairs].join('&')}`;
}

export function isPrivateAddress(url) {
  const { hostname } = new URL(url);
  return hostname.startsWith('[') ? PRIVATE_IPV6.test(hostname) : PRIVATE_NAME.test(hostname) || PRIVATE_IPV4.test(hostname);
}

export function sortForSharing(servers) {
  const sorted = { shared: [], onlyHere: [], withQuery: [], tooMany: [] };
  for (const server of servers) {
    const address = new URL(server.url);
    const isCopy = /^#\d+$/.test(address.hash);
    if (isPrivateAddress(server.url)) sorted.onlyHere.push(server);
    else if (address.search || (address.hash && !isCopy)) sorted.withQuery.push(server);
    else if (!isCopy) sorted.shared.push(server);
  }
  sorted.tooMany = sorted.shared.splice(MAX_SERVERS);
  return sorted;
}
