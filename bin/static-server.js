import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DIST = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'dist');
export const LOCAL_HOST = '127.0.0.1';
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.js': 'text/javascript',
  '.map': 'application/json',
  '.wasm': 'application/wasm',
  '.m4a': 'audio/mp4',
};

export function resolveFile(root, subPath, requestUrl) {
  const pathname = new URL(requestUrl, 'http://localhost').pathname;
  if (!pathname.startsWith(`${subPath}/`)) return null;
  const relativePath = pathname.slice(subPath.length);
  const file = normalize(join(root, relativePath.endsWith('/') ? `${relativePath}index.html` : relativePath));
  return file.startsWith(`${root}${sep}`) ? file : null;
}

export function createStaticServer({ root = DIST, subPath = '', crossOrigin = false } = {}) {
  const sharingHeaders = crossOrigin ? { 'access-control-allow-origin': '*' } : {};
  return createServer(async (request, response) => {
    if (new URL(request.url, 'http://localhost').pathname === subPath) {
      response.writeHead(301, { location: `${subPath}/` }).end();
      return;
    }
    const file = resolveFile(root, subPath, request.url);
    if (!file) {
      response.writeHead(404).end('not found');
      return;
    }
    try {
      const body = await readFile(file);
      response.writeHead(200, { 'content-type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream', ...sharingHeaders }).end(body);
    } catch {
      response.writeHead(404).end('not found');
    }
  });
}
