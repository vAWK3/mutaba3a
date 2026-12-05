import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { checkSignedPdf } from '../issuing/pdf/sign/verify.js';

/**
 * MUT-1212 (AC4, ADR-433 d5): after the me-west1 move's signing step, the evidence that both keys' documents verify:
 * one PDF issued before the cutover (old key, old certificate) and one issued after it (the new HSM key's interim
 * certificate). The integrity check a validator runs (MUT-641's checkSignedPdf); trust is the reader's own.
 *
 *   npm run signing:check -- before.pdf after.pdf
 */
export function describeSignedPdf(name: string, pdf: Uint8Array): { ok: boolean; line: string } {
  const c = checkSignedPdf(pdf);
  const at = c.timestampedAt ? c.timestampedAt.toISOString() : 'no time-stamp';
  return c.intact
    ? { ok: true, line: `${name}: intact; signer ${c.signer ?? '?'}; time-stamped ${at}${c.timestampAuthority ? ` by ${c.timestampAuthority}` : ''}` }
    : { ok: false, line: `${name}: NOT intact: ${c.problems.join('; ') || 'no signature'}` };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error('usage: npm run signing:check -- <file.pdf> [more.pdf …]');
    process.exit(2);
  }
  let ok = true;
  for (const file of files) {
    const r = describeSignedPdf(file, new Uint8Array(readFileSync(file)));
    console.log(r.line);
    ok &&= r.ok;
  }
  process.exit(ok ? 0 : 1);
}
