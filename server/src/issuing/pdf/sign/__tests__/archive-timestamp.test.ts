import { generateKeyPairSync, sign as signBytes, X509Certificate } from 'node:crypto';
import * as asn1js from 'asn1js';
import { PDFName } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { printPdf } from '../../../../pdf/print.js';
import { issueCertificate } from '../certificates.js';
import { toArrayBuffer, type SigningKey } from '../cms.js';
import { addDocumentTimestamp } from '../document-timestamp.js';
import { vriKeyOf } from '../dss.js';
import { devRevocationHttp } from '../index.js';
import { DEV_OCSP_URL, devSigningAuthority } from '../keys.js';
import { addLongTermValidation, signDocument } from '../pades.js';
import { signPdf } from '../pdf.js';
import { revocationSource } from '../revocation.js';
import { ObjectReader, revisionEndingAt, revisionsOf } from '../revisions.js';
import { localTimestamper, type Timestamper } from '../timestamp.js';
import { checkLongTermValidation, checkSignedPdf } from '../verify.js';

/** MUT-1865 (PAdES B-LTA, design D10): a document time-stamp after the DSS, then the DSS for its authority. */

const DETAILS = { reason: 'MTB3A B-LTA test', name: 'MTB3A', location: 'Nazareth', signedAt: new Date() };
const pdfOnce = printPdf({ content: [{ text: 'MTB3A archive time-stamp test' }], defaultStyle: { font: 'PlexLatin' } });
const devTsa = localTimestamper(async () => (await devSigningAuthority()).timestampAuthority);
const devRevocation = () => revocationSource({ http: devRevocationHttp(), pause: async () => undefined });
const sign = async (options: Partial<Parameters<typeof signDocument>[4]> = {}, timestamper: Timestamper = devTsa) =>
  signDocument(await pdfOnce, DETAILS, (await devSigningAuthority()).signer, timestamper, { level: 'B-LTA', revocation: devRevocation(), original: true, ...options });

/** A time-stamp authority that answers the signature's time-stamp and then fails (the document time-stamp's). */
const failsSecond = (): Timestamper => {
  let calls = 0;
  return { timestamp: (digest) => ((calls += 1), calls === 1 ? devTsa.timestamp(digest) : Promise.reject(new Error('TSA unavailable'))) };
};

describe('PAdES B-LTA (MUT-1865)', () => {
  it('a second signature: /DocTimeStamp, ETSI.RFC3161, a token over its byte ranges that covers the signature and the DSS (AC1)', async () => {
    const signed = await sign();
    const check = checkSignedPdf(signed);
    expect(check.problems).toEqual([]);
    expect(check.level).toBe('B-LTA');
    expect(check.signatures.map((s) => s.kind)).toEqual(['signature', 'document-timestamp']);
    const [signature, stamp] = check.signatures;
    const revisions = revisionsOf(signed);
    // Revision 0 the signature, 1 its DSS, 2 the document time-stamp, 3 the DSS for its authority.
    expect(revisions).toHaveLength(4);
    expect(revisionEndingAt(revisions, signature!.coveredTo)).toBe(0);
    expect(revisionEndingAt(revisions, stamp!.coveredTo)).toBe(2);
    expect(stamp!.timestamp!.genTime).not.toBeNull();
    const dict = Buffer.from(signed).toString('latin1');
    expect(dict).toMatch(/\/Type \/DocTimeStamp/);
    expect(dict).toMatch(/\/SubFilter \/ETSI\.RFC3161/);
  });

  it('the last revision adds the document time-stamp authority\'s revocation data, with a VRI entry for the time-stamp (AC2)', async () => {
    const signed = await sign();
    const stamp = checkSignedPdf(signed).signatures[1]!;
    const token = stamp.contents.subarray(0, asn1js.fromBER(toArrayBuffer(stamp.contents)).offset);
    const reader = new ObjectReader(signed, revisionsOf(signed));
    const vri = reader.dict(reader.dict(reader.catalog()!.get(PDFName.of('DSS')))!.get(PDFName.of('VRI')))!;
    expect(vri.entries()).toHaveLength(2);
    expect(reader.dict(vri.get(PDFName.of(vriKeyOf(token))))).not.toBeNull();
  });

  it('validates long-term after the signer certificate has ended, with the dev root as trust anchor (AC3)', async () => {
    const signed = await sign();
    const authority = await devSigningAuthority();
    const after = new Date(new Date(new X509Certificate(authority.signer.chain[0]!).validTo).getTime() + 86_400_000);
    expect(checkLongTermValidation(signed, { at: after, trustAnchors: [authority.root.chain[0]!] })).toEqual({ ok: true, level: 'B-LTA', problems: [] });
  });

  it('a byte changed in the document time-stamp\'s revision is caught; so is one changed in the DSS it covers', async () => {
    const signed = await sign();
    const [, stamp] = checkSignedPdf(signed).signatures;
    const revisions = revisionsOf(signed);
    const text = Buffer.from(signed).toString('latin1');
    for (const at of [text.indexOf('/Type /DocTimeStamp') + 8, text.indexOf('/DSS', revisions[0]!.end) + 2, stamp!.coveredTo - 30]) {
      const tampered = new Uint8Array(signed);
      tampered[at] = tampered[at] === 0x41 ? 0x42 : 0x41;
      expect(checkSignedPdf(tampered).intact, `byte ${at}`).toBe(false);
    }
  });

  it('the original refuses when the document time-stamp fails; a copy leaves as B-LT and logs (AC7)', async () => {
    await expect(sign({ original: true }, failsSecond())).rejects.toThrow('TSA unavailable');
    const warn = vi.fn();
    const copy = await sign({ original: false, log: { warn } }, failsSecond());
    expect(checkSignedPdf(copy)).toMatchObject({ intact: true, level: 'B-LT' });
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ event: 'signature_ltv_degraded', level: 'B-LT', wanted: 'B-LTA' }), expect.any(String));
  });

  it('warns signature_tsa_short_lived when the document time-stamp authority ends within 8 years (AC5)', async () => {
    const authority = await devSigningAuthority();
    const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const root = new X509Certificate(authority.root.chain[0]!);
    const cert = await issueCertificate({
      subject: { commonName: 'MUT-1865 short-lived time-stamping', organization: 'MTB3A tests' },
      publicKey: new Uint8Array(pair.publicKey.export({ type: 'spki', format: 'der' })),
      issuer: { name: { commonName: 'MTB3A development root', organization: 'MTB3A development (not for production)' }, publicKey: new Uint8Array(root.publicKey.export({ type: 'spki', format: 'der' })) },
      kind: 'timestamp',
      validFrom: new Date(Date.now() - 86_400_000),
      validTo: new Date(Date.now() + 2 * 365 * 86_400_000),
      issuerKeyAlgorithm: 'RSA',
      sign: authority.root.sign,
      revocation: { ocspUrl: DEV_OCSP_URL },
    });
    const shortLived: SigningKey = { chain: [cert, ...authority.root.chain], sign: async (data) => new Uint8Array(signBytes('sha256', data, pair.privateKey)) };
    const warn = vi.fn();
    const signed = await sign({ log: { warn } }, localTimestamper(async () => shortLived));
    expect(checkSignedPdf(signed).level).toBe('B-LTA');
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ event: 'signature_tsa_short_lived' }), expect.any(String));
    const quiet = vi.fn();
    await sign({ log: { warn: quiet } });
    expect(quiet).not.toHaveBeenCalled();
  });

  it('a document time-stamp on a B-T file (no DSS) verifies but is not B-LTA, and the writer leaves the earlier bytes as they were', async () => {
    const bt = await signPdf(await pdfOnce, DETAILS, (await devSigningAuthority()).signer, devTsa);
    const stamped = await addDocumentTimestamp(bt, devTsa);
    expect(Buffer.from(stamped.subarray(0, bt.length)).equals(Buffer.from(bt))).toBe(true);
    const check = checkSignedPdf(stamped);
    expect(check.problems).toEqual([]);
    expect(check.level).toBe('B-T');
    const lt = await addLongTermValidation(bt, (await devSigningAuthority()).signer.chain, devRevocation());
    expect(checkSignedPdf(await addDocumentTimestamp(lt, devTsa)).level).toBe('B-LTA');
  });
});
