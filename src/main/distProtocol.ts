import { app, protocol } from 'electron';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { mimeFromPath } from './imageUtils.js';

export const DRIFT_APP_URL = 'drift://app/index.html';

function distMime(filePath: string) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.html') return 'text/html; charset=utf-8';
  if (ext === '.js') return 'text/javascript; charset=utf-8';
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.json') return 'application/json; charset=utf-8';
  if (ext === '.woff2') return 'font/woff2';
  if (ext === '.woff') return 'font/woff';
  return mimeFromPath(filePath);
}

export function registerDistProtocolSchemes() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'drift',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true
      }
    }
  ]);
}

export function registerDistProtocolHandler() {
  const distRoot = path.normalize(path.join(app.getAppPath(), 'dist'));

  protocol.handle('drift', async (request) => {
    const url = new URL(request.url);
    let rel = decodeURIComponent(url.pathname);
    if (rel.startsWith('/')) rel = rel.slice(1);
    if (!rel) rel = 'index.html';

    const filePath = path.normalize(path.join(distRoot, rel));
    if (!filePath.startsWith(distRoot)) {
      return new Response('Forbidden', { status: 403 });
    }

    try {
      const data = await readFile(filePath);
      return new Response(data, {
        headers: {
          'Content-Type': distMime(filePath),
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET',
          'Cross-Origin-Resource-Policy': 'cross-origin'
        }
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}
