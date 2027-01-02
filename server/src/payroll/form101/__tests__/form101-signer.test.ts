import { PDFDocument } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import { appendRevision } from '../../../issuing/pdf/sign/incremental.js';
import { devRevocationHttp } from '../../../issuing/pdf/sign/index.js';
import { devSigningAuthority, type DevAuthority } from '../../../issuing/pdf/sign/keys.js';
import { addArchiveTimestamp } from '../../../issuing/pdf/sign/pades.js';
import { revocationSource } from '../../../issuing/pdf/sign/revocation.js';
import { revisionsOf } from '../../../issuing/pdf/sign/revisions.js';
import { localTimestamper } from '../../../issuing/pdf/sign/timestamp.js';
import { checkSignedPdf } from '../../../issuing/pdf/sign/verify.js';
import { declarationText } from '../declaration.js';
import { renderForm101Pdf, type Form101PdfInput } from '../pdf.js';
import { signEmployerField, trustAnchorsFrom, verifyEmployerSigned } from '../signer.js';

/** MUT-1903 AC 2 (U): the uploaded file is the locked one, signed, intact, by a certificate the configured CAs vouch for. */
const T0 = new Date('2026-12-13T12:00:00Z');
const input = (employerName = 'Studio Haddad'): Form101PdfInput => ({ data: { employer: { name: employerName }, employee: { hasIlId: true, firstName: 'Lina' } }, taxYear: 2027, versionNo: 1, employerName, declarationText: declarationText(employerName), producedAt: T0, attachments: [], variant: 'TO_SIGN' });

let dev: DevAuthority;
let toSign: Uint8Array;
let anchors: Uint8Array[];
const sign = (pdf: Uint8Array, timestamped = true) => signEmployerField(pdf, { reason: 'Employer', name: 'Studio Haddad', signedAt: new Date() }, dev.signer, timestamped ? localTimestamper(async () => dev.timestampAuthority) : null);

beforeAll(async () => {
  dev = await devSigningAuthority();
  toSign = new Uint8Array(await renderForm101Pdf(input()));
  anchors = [dev.root.chain.at(-1)!];
});

describe('the employer’s signed upload (U)', () => {
  it('accepts the locked file signed in an incremental update by a trusted chain; the date is the time-stamp’s', async () => {
    const signed = await sign(toSign);
    expect(Buffer.compare(Buffer.from(signed.subarray(0, toSign.length)), Buffer.from(toSign))).toBe(0);
    const result = verifyEmployerSigned(toSign, signed, anchors, new Date());
    expect(result).toMatchObject({ ok: true, timestamped: true });
    expect(checkSignedPdf(signed).intact).toBe(true);
  });

  it('refuses another form, a re-saved copy, an unsigned file, a changed one, an unknown CA and an expired certificate', async () => {
    const other = await sign(new Uint8Array(await renderForm101Pdf(input('Another Ltd'))));
    expect(verifyEmployerSigned(toSign, other, anchors, new Date())).toMatchObject({ ok: false, reason: 'F101_WRONG_FILE' });
    const resaved = new Uint8Array(await (await PDFDocument.load(await sign(toSign))).save({ useObjectStreams: false }));
    expect(verifyEmployerSigned(toSign, resaved, anchors, new Date())).toMatchObject({ ok: false, reason: 'F101_WRONG_FILE' });
    const unsigned = await appendRevision(toSign, ({ doc, update }) => update(doc.getPage(0).ref, doc.getPage(0).node));
    expect(verifyEmployerSigned(toSign, unsigned, anchors, new Date())).toMatchObject({ ok: false, reason: 'F101_NO_SIGNATURE' });
    const changed = Buffer.from(await sign(toSign));
    const at = changed.indexOf('/Reason', toSign.length);
    changed.write('/Reasom', at, 'latin1');
    expect(verifyEmployerSigned(toSign, new Uint8Array(changed), anchors, new Date())).toMatchObject({ ok: false, reason: 'F101_MODIFIED' });
    expect(verifyEmployerSigned(toSign, await sign(toSign), [dev.timestampAuthority.chain[0]!], new Date())).toMatchObject({ ok: false, reason: 'F101_UNTRUSTED_CERT' });
    expect(verifyEmployerSigned(toSign, await sign(toSign, false), anchors, new Date('2100-01-01T00:00:00Z'))).toMatchObject({ ok: false, reason: 'F101_CERT_EXPIRED' });
  });

  it('MUT-2486: refuses an upload whose later cross-reference points at a header naming another object', async () => {
    // A later revision the signature doesn't cover (an archive time-stamp), which on its own is accepted.
    const later = await addArchiveTimestamp(await sign(toSign), localTimestamper(async () => dev.timestampAuthority), revocationSource({ http: devRevocationHttp(), pause: async () => undefined }));
    expect(verifyEmployerSigned(toSign, later, anchors, new Date())).toMatchObject({ ok: true });
    const text = Buffer.from(later).toString('latin1');
    const root = revisionsOf(later).at(-1)!.root!;
    const from = checkSignedPdf(later).signatures.at(-1)!.coveredTo;
    const at = text.indexOf(`\n${root} 0 obj`, from - 1) + 1;
    expect(at).toBeGreaterThanOrEqual(from);
    const changed = new Uint8Array(later);
    changed.set(Buffer.from(String((root + 2) % 10), 'latin1'), at);
    expect(verifyEmployerSigned(toSign, changed, anchors, new Date())).toMatchObject({ ok: false, reason: 'F101_MODIFIED' });
  });

  it('reads the anchors from a PEM bundle', () => {
    const pem = anchors.map((der) => `-----BEGIN CERTIFICATE-----\n${Buffer.from(der).toString('base64').replace(/(.{64})/g, '$1\n')}\n-----END CERTIFICATE-----`).join('\n');
    expect(trustAnchorsFrom(pem).map((d) => Buffer.from(d).toString('hex'))).toEqual(anchors.map((d) => Buffer.from(d).toString('hex')));
    expect(trustAnchorsFrom(undefined)).toEqual([]);
  });
});
