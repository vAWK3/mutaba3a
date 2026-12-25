// Release gate config (~/Work/tools/release-gate, web standard §4.5; MUT-551).
// Anything that relaxes a rule lives in the gate's signed exemptions, never here.
//
// web     the website (landing, /privacy, /terms, the OAuth client document) on
//         Netlify. `make deploy web` / `make release web` run
//         `release-gate web mini-crm web --env production` (scripts/netlify-deploy.sh):
//         a clean build of local main, a Netlify draft smoked with the list below,
//         then production from the same checkout, smoked again.
// portal  the hosted portal and
// api     the API, both one Cloud Run service. server/scripts/deploy.sh deploys it
//         and runs `release-gate web phase mini-crm api,portal <phase>` at each step
//         (MUT-542, lib/release-gate.sh): preflight, db (MUT-543: backup, clone dry run), rc (the new revision at 0%
//         under the tag rc, smoked on its own URL), switch (the serving revision
//         saved for rollback), post_deploy. The gate's cloudrun adapter only reads
//         the service; `release-gate web mini-crm api --env production --dry-run`
//         runs the preflight. `make rollback-server` runs `release-gate rollback
//         mini-crm api`, which runs `rollback` below with the saved version.
//
// Hosts come from config/hosts.json, the one place they may be written
// (scripts/__tests__/no-hardcoded-hosts.test.ts); the GCP project and region
// from config/gcp.json (MUT-487, MUT-523).
import fs from 'node:fs';

const hosts = JSON.parse(fs.readFileSync(new URL('../config/hosts.json', import.meta.url), 'utf8')).production;
const appHost = `${hosts.portalSubdomain}.${hosts.domain}`;
const gcp = JSON.parse(fs.readFileSync(new URL('../config/gcp.json', import.meta.url), 'utf8')).production;
// The Cloud Run service deploy.sh rolls (SERVICE_NAME mutaba3a-api in production).
const apiService = `projects/${gcp.project}/locations/${gcp.region}/services/mutaba3a-api`;
// deploy.sh's ROLLBACK_TO path (lib/rollback.sh), with the version the switch saved or --to.
const rollback = ['make', '_rollback-server', 'SHA={version}'];
// The incident fast path (MUT-542 review S4): `make rollback-server-fast` → `release-gate rollback mini-crm api --fast`
// moves traffic to the revision the switch saved, by name, and checks it serves. Terraform still names the bad image:
// a plain `make rollback-server` reconciles it after, and no plain terraform apply may run until then.
const fastRollback = ['gcloud', 'run', 'services', 'update-traffic', 'mutaba3a-api', '--to-revisions={revision}=100', `--project=${gcp.project}`, `--region=${gcp.region}`];
// What the gate's refusals tell the operator to type (review 21378 N2): this repo's make targets.
const operator = { rollback: 'make rollback-server SHA={version}', fast: 'make rollback-server-fast REVISION={revision}' };

// What a Netlify page answers with: the app's root, prerendered with the page's text (MUT-691).
const SHELL = '<div id="root"';
// Every portal and API answer (server/src/app.ts).
const APP_HEADERS = { 'x-robots-tag': 'noindex', 'strict-transport-security': 'max-age=31536000', 'content-security-policy': "frame-ancestors 'none'" };

export default {
  // The defaults (folder name, ~/Work org), spelled out so a worktree checks as
  // the same app: signed settings and records are keyed on them.
  app: 'mini-crm',
  org: 'barmajiyat',
  platforms: [],
  web: {
    surfaces: {
      web: {
        kind: 'site',
        host: 'netlify',
        site: '95c9c629-63d0-4850-9b73-7d80199b8d75', // mutaba3a (Barmajiyat team); the Makefile's NETLIFY_SITE
        domain: hosts.domain,
        version: 'package.json',
        tagFormat: 'web-v{version}',
        locales: ['ar', 'en'],
        smoke: [
          // The landing, with the basic security headers (netlify.toml, WX-4).
          { path: '/', status: 200, text: 'og:site_name', header: { 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'strict-origin-when-cross-origin' } },
          // The privacy policy the store listings and the apps link to (WO-4), and the terms the apps accept.
          { path: '/privacy', status: 200, text: SHELL },
          { path: '/terms', status: 200, text: SHELL },
          // MUT-691: real HTML per language, crawl files, and a real 404 (no SPA fallback).
          { path: '/en/', status: 200, text: 'lang="en"' },
          { path: '/en/privacy', status: 200, text: 'hreflang="x-default"' },
          { path: '/robots.txt', status: 200, text: 'Sitemap:' },
          { path: '/sitemap.xml', status: 200, text: '<urlset' },
          // MUT-2019: llms.txt for AI assistants.
          { path: '/llms.txt', status: 200, text: '# MTB3A', header: { 'content-type': 'text/plain; charset=utf-8' } },
          // MUT-2263: robots.txt names the AI bots; MUT-2254: the answers in full. The bots' own fetch is `node scripts/check-crawler-access.mjs <origin>`.
          { path: '/robots.txt', status: 200, text: 'OAI-SearchBot' },
          { path: '/llms-full.txt', status: 200, text: '# MTB3A answers', header: { 'content-type': 'text/plain; charset=utf-8' } },
          { path: '/mut-691-no-such-page', status: 404, text: 'href="/"' },
          // The Malafat OAuth client identity document (MUT-387): Malafat reads it from here.
          { path: '/.well-known/oauth-client.json', status: 200, text: '"client_name": "MTB3A"' },
          // MUT-445: the retired web app's links go home, and its service worker removes itself.
          { path: '/app', status: 301, header: { location: '/' } },
          { path: '/sw.js', status: 200, text: 'registration.unregister' },
          // The social card the landing names.
          { path: '/og-card-ar-1200x630.png', status: 200, header: { 'content-type': 'image/png' } },
        ],
        wrappers: [],
      },
      portal: {
        kind: 'app',
        host: 'cloudrun',
        site: apiService,
        rollback,
        fastRollback,
        operator,
        domain: appHost,
        version: 'server/package.json',
        wrappers: ['server/scripts/deploy.sh'],
        smoke: [
          { path: '/sign-in', status: 200, text: '<div id="root"', header: APP_HEADERS },
          { path: '/signup', status: 200, header: APP_HEADERS },
          { path: '/recover', status: 200, header: APP_HEADERS },
        ],
      },
      api: {
        kind: 'api',
        host: 'cloudrun',
        site: apiService,
        rollback,
        fastRollback,
        operator,
        domain: appHost,
        version: 'server/package.json',
        openapi: 'server/openapi/openapi.yaml',
        tagFormat: 'api-v{version}',
        // MUT-543: what the db phase rehearses on a throwaway clone (user and name as in infrastructure/terraform/main.tf).
        // Only here, not on portal: one database, one backup, one clone per release.
        db: { engine: 'prisma', migrations: 'server/prisma/migrations', cwd: 'server', migrate: ['npx', 'prisma', 'migrate', 'deploy'], user: 'mutaba3a_api', name: 'mutaba3a' },
        wrappers: ['server/scripts/deploy.sh'],
        smoke: [
          { path: '/health', status: 200, text: '"status":"ok"', header: APP_HEADERS },
          { path: '/ready', status: 200, text: '"database":"ok"' },
          { path: '/v1/me', status: 401, text: 'UNAUTHENTICATED' },
          // The published contract.
          { path: '/openapi.json', status: 404, live: true }, // closed at the front door only (MUT-2404), so checked on the public address after the switch, not on the rc URL
        ],
      },
    },
  },
};
