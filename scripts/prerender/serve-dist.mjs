#!/usr/bin/env node
// MUT-691: serve a built dist-web the way Netlify does without the SPA fallback (D3), so release QA can open the
// prerendered pages and see a real 404. Dependency-free.
//
//   node scripts/prerender/serve-dist.mjs [--dist dist-web] [--port 5189] [--host 127.0.0.1]
//
// A path resolves to its file, then <path>.html, then <path>/index.html; anything else gets 404.html with 404.
// netlify.toml's redirects are not replayed (the gate smokes those against the Netlify draft), except its per-language
// 404 pages (MUT-692).
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.otf': 'font/otf',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.webmanifest': 'application/manifest+json',
};

/** The file Netlify would answer `urlPath` with, and its status. `isFile` is injected for tests. */
export function resolveStatic(dist, urlPath, isFile) {
  const root = resolve(dist);
  let notFound = { file: join(root, '404.html'), status: 404 };
  let path;
  try {
    path = decodeURIComponent(urlPath.split(/[?#]/)[0]);
  } catch {
    return notFound;
  }
  // MUT-692: netlify.toml's two 404 rules, /en/* and /he/*, each to its own language's 404 page
  const prefix = /^\/(en|he)\//.exec(path)?.[1];
  if (prefix && isFile(join(root, prefix, '404.html'))) notFound = { file: join(root, prefix, '404.html'), status: 404 };
  const inside = (file) => file === root || file.startsWith(root + sep);
  const base = resolve(root, `.${path}`);
  const candidates = path.endsWith('/') ? [join(base, 'index.html')] : [base, `${base}.html`, join(base, 'index.html')];
  for (const file of candidates) if (inside(file) && isFile(file)) return { file, status: 200 };
  return notFound;
}

const isFile = (file) => existsSync(file) && statSync(file).isFile();

export function serveDist({ dist, port, host = '127.0.0.1' }) {
  const server = createServer((req, res) => {
    const { file, status } = resolveStatic(dist, req.url ?? '/', isFile);
    if (!isFile(file)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('404');
      return;
    }
    res.writeHead(status, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  return new Promise((done) => server.listen(port, host, () => done(server)));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name, fallback) => {
    const at = process.argv.indexOf(`--${name}`);
    return at === -1 ? fallback : process.argv[at + 1];
  };
  const dist = arg('dist', 'dist-web');
  const port = Number(arg('port', '5189'));
  const host = arg('host', '127.0.0.1');
  if (!existsSync(join(dist, '404.html'))) {
    console.error(`serve-dist: ${dist}/404.html is missing; run npm run build:web first`);
    process.exit(1);
  }
  await serveDist({ dist, port, host });
  console.log(`serve-dist: ${dist} on http://${host}:${port}`);
}
