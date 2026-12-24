// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { CURRENT_TERMS } from '../../server/src/legal';
import serverPkg from '../../server/package.json';
import rawHosts from '../../config/hosts.json';
import { HOSTS, parseHostsConfig } from '../../config/hosts';
import { getValue, main as hostsMain } from '../hosts';
import { DEFAULT_PUBLIC_ORIGIN } from '../../vite.config';
import { termsManifest } from '../../src/content/legal/termsManifest';
import { LATEST_TERMS_VERSION, TERMS_VERSIONS } from '../../src/content/legal/terms';

/**
 * MUT-324 (ADR-102): the server names the terms people accept and the sha256 of
 * their text; the landing serves that text. They ship in different deploys, so
 * this test keeps the two in step, and keeps released texts frozen.
 */
const DIR = join(__dirname, '../../src/content/legal/terms');
const manifest = termsManifest(readdirSync(DIR).map((name) => ({ name, bytes: readFileSync(join(DIR, name)) })));

/**
 * Every released version's text fingerprints, frozen: a released file is never edited
 * (ADR-102). A new version adds a row; CURRENT_TERMS moves on, the old rows stay.
 */
const RELEASED_TERMS: Readonly<Record<string, { en: string; ar: string }>> = {
  '2026-10-19': {
    en: '2ed299dc133d011452175ef182ae3701ab126dc8a316d0c3befe49c4833c864c',
    ar: '7f997e6b13e6a7ed0259f71523c8c2e5b0a8ead0ed9a405be6851753b77272cc',
  },
  // MUT-382: self-service sign-up and closing, info@mtb3a.com, no free-app scope.
  '2026-10-26': {
    en: 'c81b2eaa8d880f8a2742e6aa588de421fbb0491828f7b45fa142b74fe9663669',
    ar: 'b5362228222b06304e81f3fe91d932b0c43a2e8360a368aab029753db15e8b88',
  },
  // MUT-732: the rewrite under Israeli law; Barmajiyat Ltd is the party; everyone accepts again.
  '2026-12-07': {
    en: '16daa67aec6c808c4b1f33eaea73c64cca7973f088e489f28c5fa1254304d303',
    ar: 'c03d13ef95098d72c82ae25032ebc808200ceb4237239155819d6081836103cc',
  },
  // MUT-2564: an account is needed to use MTB3A; everyone accepts again.
  '2026-12-24': {
    en: 'a6eeb31955e209eacd0e2faffc3269cb359c1cc7c5161a25eaa753f1a5df4420',
    ar: 'f6cd497e1770198c606a3ace12706e33f79f087b79f9e6cd172645676b7cd97a',
  },
};

describe('legal terms (MUT-324)', () => {
  it('every version has a frozen row, and its text still matches it', () => {
    expect(manifest.versions.map((v) => v.version).sort()).toEqual(Object.keys(RELEASED_TERMS).sort());
    for (const { version, sha256 } of manifest.versions) expect(sha256).toEqual(RELEASED_TERMS[version]);
  });

  it('the server’s current version is the landing’s latest, with the same text fingerprints', () => {
    expect(LATEST_TERMS_VERSION).toBe(CURRENT_TERMS.version);
    expect(manifest.versions[0]).toEqual({ version: CURRENT_TERMS.version, sha256: CURRENT_TERMS.sha256 });
  });

  it('the landing knows every version that has a text file', () => {
    expect([...TERMS_VERSIONS]).toEqual(manifest.versions.map((v) => v.version));
  });

  it('each text file names its own version', () => {
    for (const { version } of manifest.versions) {
      for (const locale of ['en', 'ar']) {
        expect(JSON.parse(readFileSync(join(DIR, `${version}.${locale}.json`), 'utf8')).version).toBe(version);
      }
    }
  });

  it('the deploy check reads the same public site the landing is built for (both from config/hosts.json, MUT-326)', () => {
    expect(serverPkg.scripts['terms:check-live']).toContain('hosts -- get landingOrigin');
    expect(getValue(HOSTS, 'landingOrigin')).toBe(DEFAULT_PUBLIC_ORIGIN);
  });
});

/**
 * MUT-347: a release checks its own environment's site. deploy.sh and preflight.sh pass their ENVIRONMENT as
 * MUTABA3A_ENVIRONMENT; the npm scripts resolve hosts for it, and a hosts lookup that fails stops the script.
 */
describe('the release checks resolve hosts for their own environment (MUT-347)', () => {
  const ROOT = join(__dirname, '../..');
  const ENV_FLAG = '--env "${MUTABA3A_ENVIRONMENT:-production}"';
  const run = (script: string, env: Record<string, string>) => {
    const childEnv: NodeJS.ProcessEnv = { ...process.env, ...env };
    delete childEnv.MUTABA3A_PUBLIC_ORIGIN;
    delete childEnv.MAIL_DOMAIN;
    return spawnSync('sh', ['-c', serverPkg.scripts[script as keyof typeof serverPkg.scripts]], {
      cwd: join(ROOT, 'server'),
      encoding: 'utf8',
      env: childEnv,
    });
  };

  it.each(['terms:check-live', 'email:check'])('%s passes the environment to the hosts lookup', (script) => {
    expect(serverPkg.scripts[script as keyof typeof serverPkg.scripts]).toContain(ENV_FLAG);
  });

  it('production resolves to the landing origin config/hosts.json names', () => {
    const out: string[] = [];
    const code = hostsMain(['get', 'landingOrigin', '--env', 'production'], parseHostsConfig(rawHosts), {
      out: (s) => out.push(s),
      err: () => {},
    });
    expect(code).toBe(0);
    expect(out.join('').trim()).toBe(HOSTS.landingOrigin);
  });

  it.each(['terms:check-live', 'email:check'])(
    '%s for an environment hosts.json lacks stops on the hosts error, never "origin not set"',
    (script) => {
      const r = run(script, { MUTABA3A_ENVIRONMENT: 'staging' });
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain('config/hosts.json: no "staging" environment');
      expect(r.stderr).not.toMatch(/is not set/);
    },
    30_000,
  );

  it('a rollback checks the terms its commit names, not the working tree’s', () => {
    const rollbackSh = readFileSync(join(ROOT, 'server/scripts/lib/rollback.sh'), 'utf8');
    expect(rollbackSh).toContain('MUTABA3A_ENVIRONMENT="${ENVIRONMENT}" npm --prefix "${SERVER_DIR}" run --silent terms:check-live -- --commit "${commit}"');
  });

  it('deploy.sh and the server preflight pass their ENVIRONMENT to both checks', () => {
    const deploySh = readFileSync(join(ROOT, 'server/scripts/deploy.sh'), 'utf8');
    const preflight = readFileSync(join(ROOT, 'scripts/preflight.sh'), 'utf8');
    expect(deploySh).toMatch(/MUTABA3A_ENVIRONMENT="\$\{ENVIRONMENT\}" npm --prefix "\$\{SERVER_DIR\}" run --silent terms:check-live/);
    expect(preflight).toMatch(/MUTABA3A_ENVIRONMENT="\$ENVIRONMENT" npm --prefix server run --silent terms:check-live/);
    expect(preflight).toMatch(/MUTABA3A_ENVIRONMENT="\$ENVIRONMENT" RESEND_CHECK_API_KEY="\$CHECK_KEY" npm --prefix server run --silent email:check/);
  });
});

/**
 * Review fixes 2 and 3: web ships the terms text, the server names it, so web goes
 * first; and the check refuses before the version bump, commit and push, never after.
 */
describe('releasing the terms web first (MUT-324)', () => {
  const ROOT = join(__dirname, '../..');
  const makefile = readFileSync(join(ROOT, 'Makefile'), 'utf8');
  const preflight = readFileSync(join(ROOT, 'scripts/preflight.sh'), 'utf8');
  const deploySh = readFileSync(join(ROOT, 'server/scripts/deploy.sh'), 'utf8');
  const recipe = (target: string) => {
    const start = makefile.indexOf(`\n${target}:`);
    return makefile.slice(start, makefile.indexOf('\n\n', start + 1));
  };

  it('make release full releases web before the server', () => {
    expect(makefile).toMatch(/^release-full: release-web release-server$/m);
  });

  it('the server preflight checks the terms are live, so make release server refuses before bump-version', () => {
    const serverSection = preflight.slice(preflight.indexOf('if [[ "$MODE" == "server" ]]; then\n  head_'));
    expect(serverSection).toContain('terms:check-live');
    const release = recipe('release-server');
    expect(release.indexOf('preflight-server')).toBeGreaterThan(-1);
    expect(release.indexOf('preflight-server')).toBeLessThan(release.indexOf('bump-version.sh'));
  });

  it('deploy.sh always checks again: nothing tells it the preflight already did (review pass 2)', () => {
    expect(makefile).not.toMatch(/TERMS_CHECKED_BY_PREFLIGHT/);
    expect(deploySh).not.toMatch(/TERMS_CHECKED_BY_PREFLIGHT/);
    expect(deploySh).toContain('terms:check-live');
  });

  it('only SKIP_TERMS_CHECK skips the terms check; SKIP_REMOTE (offline for origin and GCP) never does', () => {
    const block = preflight.slice(preflight.indexOf('head_ "Terms of service"'));
    const terms = block.slice(0, block.indexOf('\n  fi\n'));
    expect(terms).toContain('SKIP_TERMS_CHECK');
    expect(terms).not.toContain('SKIP_REMOTE');
    expect(makefile).toMatch(/SKIP_TERMS_CHECK=1/);
  });
});

/**
 * The legal pages rewrite (2026-11-25): a draft legal text, one with [TODO] notes for the lawyer, never ships. MUT-732
 * published it as terms 2026-12-07 and the live privacy policy once Basel answered the notes (2026-12-07).
 */
describe('the web preflight refuses draft legal text', () => {
  const preflight = readFileSync(join(__dirname, '../preflight.sh'), 'utf8');
  const webStart = preflight.indexOf('head_ "Web deploy');
  const web = preflight.slice(webStart, preflight.indexOf('if [[ "$MODE" == "server" ]]; then', webStart));

  it('greps the terms and the privacy policy for [TODO] in the web release, with no override', () => {
    expect(web).toContain("grep -l '\\[TODO' src/content/legal/terms/*.json src/lib/i18n/translations/*/landing.json");
    const guard = web.slice(web.indexOf('LEGAL_TODOS='), web.indexOf('no draft notes'));
    expect(guard).toContain('bad "');
    expect(guard).not.toMatch(/SKIP_|fail_or_/);
  });

  it('published the 2026-11-25 rewrite (MUT-732) with no lawyer notes and no draft copies left behind', () => {
    expect(readdirSync(DIR).some((name) => name.startsWith('2026-11-25'))).toBe(false);
    expect(readdirSync(join(__dirname, '../../docs/legal/drafts')).filter((n) => /^(terms|privacy-policy)-2026-11-25/.test(n))).toHaveLength(0);
    for (const name of readdirSync(DIR)) expect(readFileSync(join(DIR, name), 'utf8')).not.toContain('[TODO');
    for (const locale of ['en', 'ar']) {
      expect(readFileSync(join(__dirname, `../../src/lib/i18n/translations/${locale}/landing.json`), 'utf8')).not.toContain('[TODO');
    }
  });
});

/** Review fix 5: the privacy policy promises only the recovery the database is configured for. */
describe('the privacy policy’s backup promise (MUT-324)', () => {
  const ROOT = join(__dirname, '../..');
  const terraform = readFileSync(join(ROOT, 'server/infrastructure/terraform/main.tf'), 'utf8');
  const setting = (name: string) => Number(new RegExp(`${name}\\s*=\\s*(\\d+)`).exec(terraform)?.[1]);
  const hosted = (language: 'en' | 'ar') =>
    (JSON.parse(readFileSync(join(ROOT, `src/lib/i18n/translations/${language}/landing.json`), 'utf8')) as {
      landing: { privacyPolicy: { hostedAccounts: { body: string } } };
    }).landing.privacyPolicy.hostedAccounts.body;

  it('names the daily backups’ retention and the shorter point-in-time window, in both languages', () => {
    const backups = setting('retained_backups');
    const pointInTime = setting('transaction_log_retention_days');
    expect([backups, pointInTime]).toEqual([14, 7]);
    expect(hosted('en')).toContain(`keep each backup for ${backups} days`);
    expect(hosted('en')).toContain(`any moment in the last ${pointInTime} days`);
    expect(hosted('en')).not.toMatch(/any point in that time/);
    expect(hosted('ar')).toContain(`آخر ${pointInTime} أيام`);
  });
});
