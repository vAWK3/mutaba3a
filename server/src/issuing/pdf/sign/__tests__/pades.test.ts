import { X509Certificate } from 'node:crypto';
import { PDFName, type PDFArray } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { printPdf } from '../../../../pdf/print.js';
import { vriKeyOf } from '../dss.js';
import { appendRevision, catalogOf } from '../incremental.js';
import { devRevocationHttp, documentSignerFrom } from '../index.js';
import { devSigningAuthority } from '../keys.js';
import { addLongTermValidation, signDocument, signerRevocationStatus } from '../pades.js';
import { signPdf } from '../pdf.js';
import { answerOcspRequest } from '../revocation-authority.js';
import { revocationSource, type RevocationHttp } from '../revocation.js';
import { ObjectReader, revisionEndingAt, revisionsOf } from '../revisions.js';
import { localTimestamper } from '../timestamp.js';
import { checkLongTermValidation, checkSignedPdf } from '../verify.js';

/** MUT-855 (PAdES B-LT): signatures leave with a DSS; the original refuses without one, a copy degrades. */

const DETAILS = { reason: 'MTB3A B-LT test', name: 'MTB3A', location: 'Nazareth', signedAt: new Date() };
const pdfOnce = printPdf({ content: [{ text: 'MTB3A long-term validation test' }], defaultStyle: { font: 'PlexLatin' } });
const devTsa = localTimestamper(async () => (await devSigningAuthority()).timestampAuthority);
const devRevocation = () => revocationSource({ http: devRevocationHttp(), pause: async () => undefined });
const DOWN: RevocationHttp = {
  post: async () => ({ status: 503, contentType: null, body: new Uint8Array() }),
  getCrl: async () => ({ status: 503, contentType: null, body: new Uint8Array() }),
  getCertificate: async () => ({ status: 503, contentType: null, body: new Uint8Array() }),
};
const sign = async (options: Partial<Parameters<typeof signDocument>[4]> = {}) =>
  signDocument(await pdfOnce, DETAILS, (await devSigningAuthority()).signer, devTsa, { level: 'B-LT', revocation: devRevocation(), original: true, ...options });

async function anchorsAndEnds() {
  const authority = await devSigningAuthority();
  return {
    root: authority.root.chain[0]!,
    signerEnd: new Date(new X509Certificate(authority.signer.chain[0]!).validTo),
    tsaEnd: new Date(new X509Certificate(authority.timestampAuthority.chain[0]!).validTo),
  };
}

describe('PAdES B-LT (MUT-855)', () => {
  it('adds a DSS revision after the signature: certificates, OCSP responses and a VRI entry for the signature (AC1)', async () => {
    const signed = await sign();
    const check = checkSignedPdf(signed);
    expect(check.problems).toEqual([]);
    expect(check.level).toBe('B-LT');
    const [signature] = check.signatures;
    // The signature covers up to its own revision; the DSS revision follows it.
    expect(signature!.coveredTo).toBeLessThan(signed.length);
    expect(revisionEndingAt(revisionsOf(signed), signature!.coveredTo)).toBe(0);
    const reader = new ObjectReader(signed, revisionsOf(signed));
    const dss = reader.dss()!;
    expect(dss.certificates.length).toBe(3); // signer, root, time-stamp authority
    expect(dss.ocspResponses.length).toBe(2); // signer, time-stamp authority
    const vri = reader.dict(reader.dict(reader.catalog()!.get(PDFName.of('DSS')))!.get(PDFName.of('VRI')))!;
    const entry = reader.dict(vri.get(PDFName.of(vriKeyOf(signature!.contents))))!;
    expect((reader.resolve(entry.get(PDFName.of('OCSP'))) as PDFArray).size()).toBe(2);
  });

  it('validates long-term from the file alone after the signer certificate has ended (AC5)', async () => {
    const signed = await sign();
    const { root, signerEnd, tsaEnd } = await anchorsAndEnds();
    const after = new Date(signerEnd.getTime() + 86_400_000);
    expect(checkLongTermValidation(signed, { at: after, trustAnchors: [root] })).toEqual({ ok: true, level: 'B-LT', problems: [] });
    // Not without a trust anchor, not without the DSS, and not once the time-stamp authority has ended too (that is B-LTA's job).
    expect(checkLongTermValidation(signed, { at: after, trustAnchors: [] }).ok).toBe(false);
    const bt = await signPdf(await pdfOnce, DETAILS, (await devSigningAuthority()).signer, devTsa);
    expect(checkLongTermValidation(bt, { at: after, trustAnchors: [root] }).problems).toContain('no DSS');
    expect(checkLongTermValidation(signed, { at: new Date(tsaEnd.getTime() + 86_400_000), trustAnchors: [root] }).problems.join()).toContain('needs a newer archive time-stamp');
  });

  it('the original refuses when a revocation source fails; a copy leaves as B-T and logs signature_ltv_degraded (AC4)', async () => {
    const down = revocationSource({ http: DOWN, pause: async () => undefined });
    await expect(sign({ revocation: down, original: true })).rejects.toMatchObject({ name: 'RevocationError' });
    const warn = vi.fn();
    const copy = await sign({ revocation: down, original: false, log: { warn } });
    expect(checkSignedPdf(copy)).toMatchObject({ intact: true, level: 'B-T' });
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ event: 'signature_ltv_degraded', level: 'B-T', wanted: 'B-LT' }), expect.any(String));
  });

  it('a revoked signer certificate signs nothing, original or copy, as a setup problem (AC4)', async () => {
    const authority = await devSigningAuthority();
    const signerSerial = new X509Certificate(authority.signer.chain[0]!).serialNumber;
    const revoking: RevocationHttp = { ...DOWN, post: async (_url, body) => ({ status: 200, contentType: 'application/ocsp-response', body: await answerOcspRequest(body, { responder: authority.root, status: (s) => (s === signerSerial ? 'revoked' : 'good') }) }) };
    const revocation = revocationSource({ http: revoking, pause: async () => undefined });
    for (const original of [true, false]) await expect(sign({ revocation, original })).rejects.toMatchObject({ name: 'SigningSetupError', reason: 'CERTIFICATE_REVOKED' });
    expect((await signerRevocationStatus(authority.signer.chain, revocation, new Date())).level).toBe('error');
    expect((await signerRevocationStatus(authority.signer.chain, devRevocation(), new Date())).level).toBe('info');
  });

  it('ISSUING_SIGNATURE_LEVEL=B-T is the kill switch: no DSS, no revocation call (AC8)', async () => {
    const post = vi.fn(DOWN.post);
    const signer = documentSignerFrom({ NODE_ENV: 'development', ISSUING_SIGNING_TIMEOUT_MS: 5000, ISSUING_SIGNATURE_LEVEL: 'B-T' }, { revocationHttp: { ...DOWN, post } })!;
    expect(checkSignedPdf(await signer.sign(await pdfOnce, DETAILS, { original: true })).level).toBe('B-T');
    expect(post).not.toHaveBeenCalled();
    const lt = documentSignerFrom({ NODE_ENV: 'development', ISSUING_SIGNING_TIMEOUT_MS: 5000 })!;
    expect(checkSignedPdf(await lt.sign(await pdfOnce, DETAILS, { original: true })).level).toBe('B-LTA');
  });

  it('a later revision that changes the signed document is reported; one that only adds a DSS is not', async () => {
    const signed = await signPdf(await pdfOnce, DETAILS, (await devSigningAuthority()).signer, devTsa);
    const changed = await appendRevision(signed, ({ doc, update }) => {
      const page = doc.getPage(0);
      page.node.set(PDFName.of('Rotate'), doc.context.obj(90));
      update(page.ref, page.node);
    });
    expect(checkSignedPdf(changed).problems.join()).toMatch(/a later revision changes object \d+/);
    const catalogChanged = await appendRevision(signed, ({ doc, update }) => {
      const { ref, dict } = catalogOf(doc);
      dict.set(PDFName.of('OpenAction'), doc.context.obj([doc.getPage(0).ref, PDFName.of('Fit')]));
      update(ref, dict);
    });
    expect(checkSignedPdf(catalogChanged).intact).toBe(false);
    const extended = await addLongTermValidation(signed, (await devSigningAuthority()).signer.chain, devRevocation());
    expect(checkSignedPdf(extended).problems).toEqual([]);
    // A byte changed in the DSS revision's trailer breaks the file's end.
    const broken = new Uint8Array(extended);
    broken[broken.length - 3] = 0x41;
    expect(checkSignedPdf(broken).intact).toBe(false);
  });
});
