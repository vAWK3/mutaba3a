import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyFlagLayers, describeFlagDrift, PROD_FLAGS_FILE } from './flag-layers.js';
import { SERVER_DIR } from './prod-flags-files.js';

/**
 * MUT-1950: imported first by src/index.ts. Fills the flag layers into process.env before loadConfig() reads it, on the
 * dev server and local QA only: a deployed API (production, staging) never reads files. MUTABA3A_NO_FLAG_LAYERS=1 skips it.
 */
function readIfPresent(name: string): string | undefined {
  try {
    return readFileSync(join(SERVER_DIR, name), 'utf8');
  } catch {
    return undefined;
  }
}

export let flagStartupLine: string | undefined;

const deployed = process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'staging';
if (!deployed && process.env.MUTABA3A_NO_FLAG_LAYERS !== '1') {
  const origin = applyFlagLayers(process.env, { read: readIfPresent, nextRelease: process.env.QA_NEXT_RELEASE === '1' });
  flagStartupLine = describeFlagDrift(process.env, readIfPresent(PROD_FLAGS_FILE), origin).line;
}
