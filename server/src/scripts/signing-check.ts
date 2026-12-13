import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { X509Certificate } from 'node:crypto';
import { ObjectReader, revisionsOf } from '../issuing/pdf/sign/revisions.js';
import { checkLongTermValidation, checkSignedPdf } from '../issuing/pdf/sign/verify.js';

/**
 * MUT-1212 (AC4, ADR-433 d5): after the me-west1 move's signing step, the evidence that both keys' documents verify:
 * one PDF issued before the cutover (old key, old certificate) and one issued after it (the new HSM key's interim
 * certificate). The integrity check a validator runs (MUT-641's checkSignedPdf); trust is the reader's own.
 *
 *   npm run signing:check -- before.pdf after.pdf
 *
 * MUT-855: it also prints the PAdES level (B-T, B-LT, B-LTA) and, from B-LT up, whether the file validates long-term
 * from its DSS alone, today, anchored at the roots the file itself carries (trusting them is the reader's call).
 */
function selfIssued(der: Uint8Array): boolean {
  try {
    const cert = new X509Certificate(der);
    return cert.checkIssued(cert) && cert.verify(cert.publicKey);
  } catch {
    return false;
  }
}

export function describeSignedPdf(name: string, pdf: Uint8Array, at: Date = new Date()): { ok: boolean; line: string } {
  const c = checkSignedPdf(pdf);
  const stamped = c.timestampedAt ? c.timestampedAt.toISOString() : 'no time-stamp';
  if (!c.intact) return { ok: false, line: `${name}: NOT intact: ${c.problems.join('; ') || 'no signature'}` };
  const line = `${name}: intact; signer ${c.signer ?? '?'}; time-stamped ${stamped}${c.timestampAuthority ? ` by ${c.timestampAuthority}` : ''}; level ${c.level ?? '?'}`;
  if (c.level === 'B-T' || c.level === null) return { ok: true, line };
  const dss = new ObjectReader(pdf, revisionsOf(pdf)).dss();
  const roots = [...(dss?.certificates ?? []), ...c.signatures.flatMap((s) => [...s.certificates, ...(s.timestamp?.certificates ?? [])])].filter(selfIssued);
  const ltv = checkLongTermValidation(pdf, { at, trustAnchors: roots });
  return ltv.ok ? { ok: true, line: `${line}; LTV: ok` } : { ok: false, line: `${line}; LTV: NOT ok: ${ltv.problems.join('; ')}` };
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
