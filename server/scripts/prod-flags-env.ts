/**
 * MUT-1950: writes server/.env.prod-flags, the API environment production runs with (feature flags from
 * production.tfvars through the Terraform env mappings, external services on their local fakes).
 *
 *   npx tsx scripts/prod-flags-env.ts            write server/.env.prod-flags
 *   npx tsx scripts/prod-flags-env.ts --print    print it instead (flags only; never a secret)
 *
 * Run by `npm --prefix server run dev` and by the release-qa local setup. PROD_TFVARS names another tfvars file.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readProductionFlags, SERVER_DIR } from '../src/env/prod-flags-files.js';
import { renderEnvFile } from '../src/env/prod-flags.js';

const { production, source } = readProductionFlags();
const text = renderEnvFile({ production, source });
if (process.argv.includes('--print')) {
  process.stdout.write(text);
} else {
  writeFileSync(join(SERVER_DIR, '.env.prod-flags'), text);
  const on = Object.values(production.flags).filter((v) => v === 'true').length;
  console.log(`[prod-flags] .env.prod-flags written from ${source}: ${Object.keys(production.flags).length} flags, ${on} on`);
}
