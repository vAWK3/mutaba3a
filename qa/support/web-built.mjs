#!/usr/bin/env node
/**
 * MUT-691: the `web-built` QA app. What search engines and visitors without JavaScript get can only be seen on the
 * built website: `npm run build:web` (Vite, then the prerender), served the way Netlify serves it with no SPA
 * fallback (scripts/prerender/serve-dist.mjs), on 127.0.0.1:5189. Telemetry stays off (the env the QA config
 * passes, and the loopback host, ADR-236). Ports 5173-5178 and 5187-5188 belong to the other QA apps.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveDist } from '../../scripts/prerender/serve-dist.mjs';

export const WEB_BUILT_PORT = 5189;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const build = spawnSync('npm', ['run', 'build:web'], { cwd: ROOT, stdio: 'inherit', env: process.env });
if (build.status !== 0) {
  console.error(`[web-built] npm run build:web failed (${build.status ?? build.signal})`);
  process.exit(1);
}
await serveDist({ dist: path.join(ROOT, 'dist-web'), port: WEB_BUILT_PORT, host: '127.0.0.1' });
console.log(`[web-built] dist-web on http://127.0.0.1:${WEB_BUILT_PORT}`);
