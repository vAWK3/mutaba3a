import { describe, expect, it } from 'vitest';
import { printPdf } from '../../pdf/print.js';
import { devDocumentSigner } from '../../issuing/pdf/sign/index.js';
import { devSigningAuthority } from '../../issuing/pdf/sign/keys.js';
import { signPdf } from '../../issuing/pdf/sign/pdf.js';
import { localTimestamper } from '../../issuing/pdf/sign/timestamp.js';
import { describeSignedPdf } from '../signing-check.js';

/** MUT-1212 (AC4): signing:check, the evidence that a document issued before and after the move both verify. */
const DETAILS = { reason: 'MTB3A test', name: 'MTB3A', location: 'Nazareth', signedAt: new Date('2026-12-12T21:30:00Z') };

describe('signing:check (MUT-1212)', () => {
  it('reports a signed PDF intact with its signer, and a changed or unsigned one as not', async () => {
    const authority = await devSigningAuthority();
    const pdf = await printPdf({ content: [{ text: 'MTB3A move check' }], defaultStyle: { font: 'PlexLatin' } });
    const signed = await signPdf(pdf, DETAILS, authority.signer, localTimestamper(async () => authority.timestampAuthority));
    const good = describeSignedPdf('after.pdf', signed);
    expect(good.ok).toBe(true);
    expect(good.line).toMatch(/^after.pdf: intact; signer [\s\S]*MTB3A development document signing[\s\S]*; time-stamped \d{4}-/);
    const changed = new Uint8Array(signed);
    changed[100] = changed[100]! ^ 1;
    expect(describeSignedPdf('changed.pdf', changed).ok).toBe(false);
    const unsigned = describeSignedPdf('plain.pdf', pdf);
    expect(unsigned.ok).toBe(false);
    expect(unsigned.line).toMatch(/^plain.pdf: NOT intact/);
    expect(good.line).toMatch(/; level B-T$/);
  });

  it('MUT-855: prints the level and, from B-LT up, the long-term validation from the file alone', async () => {
    const pdf = await printPdf({ content: [{ text: 'MTB3A LTV check' }], defaultStyle: { font: 'PlexLatin' } });
    const signed = await devDocumentSigner().sign(pdf, DETAILS);
    const line = describeSignedPdf('lt.pdf', signed);
    expect(line).toMatchObject({ ok: true });
    expect(line.line).toMatch(/; level B-LTA; LTV: ok$/);
  });
});
