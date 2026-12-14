/**
 * MUT-1950: a QA API starts as production will start after the next release. This writes server/.env.prod-flags
 * (production.tfvars through the Terraform env mappings, external services on their local fakes) before the API is
 * spawned; the API itself layers it, then server/.env.next-release-flags when QA_NEXT_RELEASE=1, under every
 * variable the env block of the spawn sets. Telemetry stays off (SENTRY_ENABLED / POSTHOG_ENABLED are forced false).
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server');

/** Regenerates server/.env.prod-flags; returns the env the spawn adds so the API layers the next release too. */
export function productionFlagsEnv() {
  execFileSync('npx', ['tsx', 'scripts/prod-flags-env.ts'], { cwd: SERVER, stdio: 'inherit' });
  return { QA_NEXT_RELEASE: '1' };
}
