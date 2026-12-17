import { readFileSync } from 'node:fs';
import { X509Certificate } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { revocationSource, type RevocationHttp } from '../revocation.js';
import { BUNDLED_TRUST_ANCHORS } from '../trust-anchors.js';

/**
 * MUT-2101: timestamp.sectigo.com's chain ends in Sectigo's time-stamping root cross-signed by "USERTrust RSA
 * Certification Authority", with an OCSP URL but no caIssuers URL. The walk finds USERTrust among the bundled anchors,
 * asks R46's status with it as issuer, and stops at that self-signed root. Real certificates and OCSP answers captured
 * 2026-12-17 (all good from 2026-12-14 16:35 to 2026-12-20 21:45 UTC), served by a fake network.
 */

const fixture = (name: string) => readFileSync(new URL(`./fixtures/sectigo-tsa/${name}`, import.meta.url));
const certificate = (name: string) => new X509Certificate(fixture(name));
const chain = ['c1.pem', 'c2.pem', 'c3.pem'].map((name) => new Uint8Array(certificate(name).raw));
const at = new Date('2026-12-17T00:00:00Z');
const noPause = async () => undefined;

/** OCSP answers picked by the serial the request asks about; no CRL, no caIssuers certificate. */
function network() {
  const answers = ['c1', 'c2', 'c3'].map((n) => ({ serial: certificate(`${n}.pem`).serialNumber, body: new Uint8Array(fixture(`${n}.ocsp.der`)) }));
  const calls = { post: [] as string[], crl: 0, cert: 0 };
  const missing = { status: 404, contentType: null, body: new Uint8Array() };
  const http: RevocationHttp = {
    post: async (url, body) => {
      calls.post.push(url);
      const hex = Buffer.from(body).toString('hex').toUpperCase();
      const hit = answers.find((a) => hex.includes(a.serial));
      return hit ? { status: 200, contentType: 'application/ocsp-response', body: hit.body } : missing;
    },
    getCrl: async () => {
      calls.crl += 1;
      return missing;
    },
    getCertificate: async () => {
      calls.cert += 1;
      return missing;
    },
  };
  return { http, calls };
}

describe("a time-stamp authority chain whose root's issuer is a bundled anchor (MUT-2101)", () => {
  it('collects every answer, asking R46 at ocsp.usertrust.com with USERTrust as its issuer, and stops at USERTrust', async () => {
    const { http, calls } = network();
    const result = await revocationSource({ http, pause: noPause, now: () => at }).collect(chain, { signedAt: at });
    expect(result.ocspResponses).toHaveLength(3);
    expect(result.skipped).toEqual([]);
    expect(calls.post).toEqual(['http://ocsp.sectigo.com', 'http://ocsp.sectigo.com', 'http://ocsp.usertrust.com']);
    expect(calls.cert).toBe(0);
    expect(new X509Certificate(result.certificates.at(-1)!).subject).toContain('CN=USERTrust RSA Certification Authority');
  });

  it('the bundled USERTrust root is the self-signed one (SHA-256 E7:93:C9:B0…CB:D2)', () => {
    const usertrust = BUNDLED_TRUST_ANCHORS.map((c) => new X509Certificate(c)).find((c) => c.subject.includes('CN=USERTrust RSA Certification Authority'));
    expect(usertrust?.fingerprint256).toBe('E7:93:C9:B0:2F:D8:AA:13:E2:1C:31:22:8A:CC:B0:81:19:64:3B:74:9C:89:89:64:B1:74:6D:46:C3:D4:CB:D2');
    expect(usertrust && usertrust.checkIssued(usertrust) && usertrust.verify(usertrust.publicKey)).toBe(true);
  });

  it('without the anchor, the root still has no issuer and collecting still refuses', async () => {
    const { http } = network();
    await expect(revocationSource({ http, pause: noPause, now: () => at, anchors: [] }).collect(chain, { signedAt: at })).rejects.toMatchObject({
      name: 'RevocationError',
      message: expect.stringContaining('Sectigo Public Time Stamping Root R46 is not in the chain'),
    });
  });
});
