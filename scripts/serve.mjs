#!/usr/bin/env node
/** Tiny static server with SPA fallback, used for `npm run preview` and browser tests. */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' };

/** Site-wide headers from vercel.json (security policy etc.), so local runs behave like the deployment. */
function siteHeaders() {
  try {
    const cfg = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
    const all = (cfg.headers ?? []).find((h) => h.source === '/(.*)');
    return Object.fromEntries((all?.headers ?? []).map((h) => [h.key, h.value]));
  } catch {
    return { 'Permissions-Policy': 'microphone=(self)' };
  }
}

export function serve(dir, port = 4173) {
  const root = path.resolve(dir);
  const headers = siteHeaders();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let file = path.join(root, decodeURIComponent(url.pathname));
    if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
    res.writeHead(200, { ...headers, 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  server.listen(port, () => console.log(`serving ${dir} at http://localhost:${port}`));
  return server;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  serve(process.argv[2] ?? 'dist', Number(process.argv[3] ?? 4173));
}
