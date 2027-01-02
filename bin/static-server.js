import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DIST = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'dist');
export const LOCAL_HOST = '127.0.0.1';
const LOCAL_ORIGIN = 'http://localhost';
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.map': 'application/json',
  '.wasm': 'application/wasm',
  '.m4a': 'audio/mp4',
};

function pathOf(requestUrl) {
  return URL.canParse(requestUrl, LOCAL_ORIGIN) ? new URL(requestUrl, LOCAL_ORIGIN).pathname : null;
}

export function resolveFile(root, subPath, requestUrl) {
  const pathname = pathOf(requestUrl);
  if (!pathname?.startsWith(`${subPath}/`)) return null;
  const relativePath = pathname.slice(subPath.length);
  const file = normalize(join(root, relativePath.endsWith('/') ? `${relativePath}index.html` : relativePath));
  return file.startsWith(`${root}${sep}`) ? file : null;
}

export function createStaticServer({ root = DIST, subPath = '', crossOrigin = false, pricesFile = null } = {}) {
  const sharingHeaders = crossOrigin ? { 'access-control-allow-origin': '*' } : {};
  return createServer(async (request, response) => {
    if (pathOf(request.url) === subPath) {
      response.writeHead(301, { location: `${subPath}/` }).end();
      return;
    }
    const asksForPrices = pricesFile && pathOf(request.url) === `${subPath}/prices.json`;
    const file = asksForPrices ? pricesFile : resolveFile(root, subPath, request.url);
    if (!file) {
      response.writeHead(404).end('not found');
      return;
    }
    try {
      const body = await readFile(file);
      response
        .writeHead(200, { 'content-type': CONTENT_TYPES[asksForPrices ? '.json' : extname(file)] ?? 'application/octet-stream', ...sharingHeaders })
        .end(body);
    } catch {
      response.writeHead(404).end('not found');
    }
  });
}
