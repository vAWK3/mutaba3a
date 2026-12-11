import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * MUTABA3A-API-4 (2026-12-09): the API's Sentry events arrived with minified-looking `dist/*.js` frames, because
 * nothing uploaded the build's source maps. The upload lives in shell and Docker, which no unit test runs, so this
 * pins the wiring: a change that drops a link of the chain fails here instead of shipping unreadable stacks.
 * The chain: tsc writes maps with their sources, the Docker builder injects Debug IDs and uploads them under the
 * runtime's release (using a BuildKit secret, never an ARG), deploy.sh hands it the token and the release, and the
 * Makefile finds the token in the Keychain.
 */
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const readRoot = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');

const dockerfile = read('Dockerfile');
const deploy = read('scripts/deploy.sh');
const makefile = readRoot('Makefile');

describe('API source maps reach Sentry', () => {
  it('tsc writes maps that carry their sources, so Sentry can show the code around a frame', () => {
    const config = JSON.parse(read('tsconfig.build.json').replace(/\/\/.*$/gm, '')) as { compilerOptions: Record<string, unknown> };
    expect(config.compilerOptions.sourceMap).toBe(true);
    expect(config.compilerOptions.inlineSources).toBe(true);
  });

  it('the Docker builder uploads them with a pinned CLI to the EU project, before the dev dependencies are pruned', () => {
    expect(dockerfile).toMatch(/@sentry\/cli@\d+\.\d+\.\d+ sourcemaps upload dist/);
    expect(dockerfile).toContain('SENTRY_URL=https://de.sentry.io');
    expect(dockerfile).toContain('SENTRY_ORG=barmajiyat-ltd');
    expect(dockerfile).toContain('SENTRY_PROJECT=mutaba3a-api');
    expect(dockerfile.indexOf('sourcemaps upload')).toBeLessThan(dockerfile.indexOf('npm prune'));
  });

  it('files them under the release the running API reports', () => {
    expect(dockerfile).toContain('--release "${SENTRY_RELEASE}"');
    expect(deploy).toMatch(/SENTRY_RELEASE="mutaba3a-api@\$\(node -p "require\('\$\{SERVER_DIR\}\/package\.json'\)\.version"\)\+\$\{SHORT_SHA\}"/);
    expect(deploy).toContain('--build-arg "SENTRY_RELEASE=${SENTRY_RELEASE}"');
  });

  it('reads the token from a BuildKit secret, so it is in no image layer, build arg or environment', () => {
    expect(dockerfile).toContain('--mount=type=secret,id=sentry_auth_token');
    expect(dockerfile).not.toMatch(/^\s*(ARG|ENV)\s+SENTRY_AUTH_TOKEN/m);
    expect(deploy).toContain('--secret id=sentry_auth_token,env=SENTRY_AUTH_TOKEN');
  });

  it('skips the upload without a token (CI builds the image to prove it assembles)', () => {
    expect(dockerfile).toMatch(/if \[ -s \/run\/secrets\/sentry_auth_token \]/);
  });

  it('refuses a release that reports errors with no token to upload the maps', () => {
    expect(deploy).toMatch(/SENTRY_ENABLED.*== "true".*\n?.*SENTRY_AUTH_TOKEN|SENTRY_AUTH_TOKEN.*\n?.*SENTRY_ENABLED/s);
    expect(deploy).toContain('the API would ship unreadable crash stacks');
  });

  it('make release-server finds the token in the Keychain whether or not the portal has a DSN', () => {
    const block = makefile.slice(makefile.indexOf('token="$${SENTRY_AUTH_TOKEN:-}"'));
    const lookup = block.indexOf('security find-generic-password');
    const portalCheck = block.indexOf('MUTABA3A_SENTRY_DSN:-}" ] && [ -z "$$token" ]');
    expect(lookup).toBeGreaterThan(-1);
    expect(lookup).toBeLessThan(portalCheck);
  });
});
