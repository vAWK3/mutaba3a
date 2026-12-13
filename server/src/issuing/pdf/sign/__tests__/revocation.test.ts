import { generateKeyPairSync, sign as signBytes, X509Certificate } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { issueCertificate } from '../certificates.js';
import { parseCertificate, type SigningKey } from '../cms.js';
import { devSigningAuthority, DEV_OCSP_URL } from '../keys.js';
import { answerOcspRequest, issueCrl, type OcspAnswer } from '../revocation-authority.js';
import { revocationHttp, revocationSource, RevocationError, type RevocationHttp } from '../revocation.js';

/** MUT-855 (design D4-D6): revocation data for a chain, against the development root's responder and a fake network. */

const OCSP_URL = 'http://ocsp.test.invalid/';
const CRL_URL = 'http://crl.test.invalid/root.crl';
const ISSUER_URL = 'http://ca.test.invalid/root.cer';
const YEAR = 365 * 86_400_000;
const noPause = async () => undefined;

async function issued(kind: 'signer' | 'timestamp' | 'ocsp', revocation: Parameters<typeof issueCertificate>[0]['revocation'], issuer?: SigningKey): Promise<SigningKey> {
  const root = issuer ?? (await devSigningAuthority()).root;
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const rootCert = new X509Certificate(root.chain[0]!);
  const der = await issueCertificate({
    subject: { commonName: `MUT-855 test ${kind}`, organization: 'MTB3A tests' },
    publicKey: new Uint8Array(pair.publicKey.export({ type: 'spki', format: 'der' })),
    issuer: { name: { commonName: 'MTB3A development root', organization: 'MTB3A development (not for production)' }, publicKey: new Uint8Array(rootCert.publicKey.export({ type: 'spki', format: 'der' })) },
    kind,
    validFrom: new Date(Date.now() - YEAR),
    validTo: new Date(Date.now() + YEAR),
    issuerKeyAlgorithm: 'RSA',
    sign: root.sign,
    ...(revocation ? { revocation } : {}),
  });
  return { chain: [der, ...root.chain], sign: async (data) => new Uint8Array(signBytes('sha256', data, pair.privateKey)) };
}

interface Calls {
  post: number;
  crl: number;
  cert: number;
}

/** A network where the OCSP URL answers as `answer` says (or fails), the CRL URL serves `crl`, the CA issuers URL the root. */
async function network(options: { ocsp?: Partial<OcspAnswer> | 'down' | ((n: number) => Partial<OcspAnswer> | 'down'); crl?: Uint8Array | 'down' } = {}): Promise<{ http: RevocationHttp; calls: Calls }> {
  const authority = await devSigningAuthority();
  const calls: Calls = { post: 0, crl: 0, cert: 0 };
  const http: RevocationHttp = {
    post: async (url, body) => {
      calls.post += 1;
      const plan = typeof options.ocsp === 'function' ? options.ocsp(calls.post) : options.ocsp;
      if (plan === 'down' || ![OCSP_URL, DEV_OCSP_URL].includes(url)) return { status: 503, contentType: null, body: new Uint8Array() };
      return { status: 200, contentType: 'application/ocsp-response', body: await answerOcspRequest(body, { responder: authority.root, ...plan }) };
    },
    getCrl: async () => {
      calls.crl += 1;
      if (!options.crl || options.crl === 'down') return { status: 404, contentType: null, body: new Uint8Array() };
      return { status: 200, contentType: 'application/pkix-crl', body: options.crl };
    },
    getCertificate: async () => {
      calls.cert += 1;
      return { status: 200, contentType: 'application/pkix-cert', body: authority.root.chain[0]! };
    },
  };
  return { http, calls };
}

const serialOf = (der: Uint8Array) => new X509Certificate(der).serialNumber;

describe('revocation data for a chain (MUT-855)', () => {
  const signedAt = () => new Date();

  it('OCSP good: the response is verified, kept, and the whole chain goes along; the root needs nothing', async () => {
    const leaf = await issued('signer', { ocspUrl: OCSP_URL });
    const { http, calls } = await network();
    const result = await revocationSource({ http, pause: noPause }).collect(leaf.chain, { signedAt: signedAt() });
    expect(result.ocspResponses).toHaveLength(1);
    expect(result.crls).toHaveLength(0);
    expect(result.certificates).toHaveLength(2);
    expect(result.skipped).toEqual([]);
    expect(calls.post).toBe(1);
  });

  it('a revoked certificate is reported as revoked; an unknown one as a failure', async () => {
    const leaf = await issued('signer', { ocspUrl: OCSP_URL });
    const revoked = await network({ ocsp: { status: (serial) => (serial === serialOf(leaf.chain[0]!) ? 'revoked' : 'good') } });
    await expect(revocationSource({ http: revoked.http, pause: noPause }).collect(leaf.chain, { signedAt: signedAt() })).rejects.toMatchObject({ name: 'RevocationError', revoked: true });
    const unknown = await network({ ocsp: { status: () => 'unknown' } });
    await expect(revocationSource({ http: unknown.http, pause: noPause }).collect(leaf.chain, { signedAt: signedAt() })).rejects.toMatchObject({ revoked: false, message: expect.stringContaining('does not know') });
  });

  it('a response signed by a key that is neither the issuer nor a responder it certified is refused', async () => {
    const leaf = await issued('signer', { ocspUrl: OCSP_URL });
    const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const forged: SigningKey = { chain: (await devSigningAuthority()).root.chain, sign: async (data) => new Uint8Array(signBytes('sha256', data, stranger.privateKey)) };
    const { http } = await network({ ocsp: { responder: forged } });
    await expect(revocationSource({ http, pause: noPause }).collect(leaf.chain, { signedAt: signedAt() })).rejects.toThrow('not signed by the issuer');
  });

  it('a delegated responder is accepted with id-kp-OCSPSigning (its certificate joins the DSS), refused without', async () => {
    const leaf = await issued('signer', { ocspUrl: OCSP_URL });
    const delegated = await issued('ocsp', undefined);
    const good = await network({ ocsp: { responder: delegated, includeResponderCertificate: true } });
    const result = await revocationSource({ http: good.http, pause: noPause }).collect(leaf.chain, { signedAt: signedAt() });
    expect(result.certificates.some((c) => Buffer.from(c).equals(Buffer.from(delegated.chain[0]!)))).toBe(true);
    const noEku = await issued('ocsp', { ocspSigning: false });
    const bad = await network({ ocsp: { responder: noEku, includeResponderCertificate: true } });
    await expect(revocationSource({ http: bad.http, pause: noPause }).collect(leaf.chain, { signedAt: signedAt() })).rejects.toThrow('not certified for OCSP signing');
  });

  it('a response that was no longer current at the signing time is refused', async () => {
    const leaf = await issued('signer', { ocspUrl: OCSP_URL });
    const { http } = await network({ ocsp: { thisUpdate: new Date(Date.now() - 3 * 86_400_000), nextUpdate: new Date(Date.now() - 2 * 86_400_000) } });
    await expect(revocationSource({ http, pause: noPause }).collect(leaf.chain, { signedAt: signedAt() })).rejects.toThrow('older than the signature');
    const stale = await network({ ocsp: { thisUpdate: new Date(Date.now() - 60 * 60_000), nextUpdate: null } });
    await expect(revocationSource({ http: stale.http, pause: noPause }).collect(leaf.chain, { signedAt: signedAt() })).rejects.toThrow('older than the signature');
  });

  it('a responder hiccup gets one retry; two in a row fall back to the CRL', async () => {
    const leaf = await issued('signer', { ocspUrl: OCSP_URL, crlUrl: CRL_URL });
    const flaky = await network({ ocsp: (n) => (n === 1 ? 'down' : {}) });
    expect((await revocationSource({ http: flaky.http, pause: noPause }).collect(leaf.chain, { signedAt: signedAt() })).ocspResponses).toHaveLength(1);
    expect(flaky.calls.post).toBe(2);
    const crl = await issueCrl((await devSigningAuthority()).root);
    const down = await network({ ocsp: 'down', crl });
    const result = await revocationSource({ http: down.http, pause: noPause }).collect(leaf.chain, { signedAt: signedAt() });
    expect(down.calls.post).toBe(2);
    expect(result.crls).toHaveLength(1);
    expect(result.ocspResponses).toHaveLength(0);
  });

  it('a CRL listing the certificate is a revocation; a CRL signed by someone else is refused', async () => {
    const leaf = await issued('signer', { crlUrl: CRL_URL });
    const root = (await devSigningAuthority()).root;
    const listed = await network({ crl: await issueCrl(root, { revoked: [parseCertificate(leaf.chain[0]!).serialNumber] }) });
    await expect(revocationSource({ http: listed.http, pause: noPause }).collect(leaf.chain, { signedAt: signedAt() })).rejects.toMatchObject({ revoked: true });
    const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const forged = await issueCrl({ chain: root.chain, sign: async (data) => new Uint8Array(signBytes('sha256', data, stranger.privateKey)) });
    const bad = await network({ crl: forged });
    await expect(revocationSource({ http: bad.http, pause: noPause }).collect(leaf.chain, { signedAt: signedAt() })).rejects.toThrow('not signed by its issuer');
  });

  it('a certificate with no revocation URL (the interim self-issued one) is skipped, not an error', async () => {
    const leaf = await issued('signer', undefined);
    const { http, calls } = await network();
    const result = await revocationSource({ http, pause: noPause }).collect(leaf.chain, { signedAt: signedAt() });
    expect(result.skipped).toEqual([new X509Certificate(leaf.chain[0]!).subject.replace(/\n/g, ', ')]);
    expect(result.ocspResponses).toHaveLength(0);
    expect(calls.post).toBe(0);
  });

  it('an issuer missing from the chain is fetched from the caIssuers URL', async () => {
    const leaf = await issued('timestamp', { ocspUrl: OCSP_URL, caIssuersUrl: ISSUER_URL });
    const { http, calls } = await network();
    const result = await revocationSource({ http, pause: noPause }).collect([leaf.chain[0]!], { signedAt: signedAt() });
    expect(calls.cert).toBe(1);
    expect(result.certificates).toHaveLength(2);
    expect(result.ocspResponses).toHaveLength(1);
  });

  it('a verified answer is reused within the hour', async () => {
    const leaf = await issued('signer', { ocspUrl: OCSP_URL });
    const { http, calls } = await network();
    const source = revocationSource({ http, pause: noPause });
    await source.collect(leaf.chain, { signedAt: signedAt() });
    await source.collect(leaf.chain, { signedAt: signedAt() });
    expect(calls.post).toBe(1);
    let clock = Date.now() + 61 * 60_000;
    const later = revocationSource({ http, pause: noPause, now: () => new Date(clock) });
    await later.collect(leaf.chain, { signedAt: new Date(clock) });
    clock += 61 * 60_000;
    await later.collect(leaf.chain, { signedAt: new Date(clock) });
    expect(calls.post).toBe(3);
  });

  it('an oversized OCSP reply is refused while it streams', async () => {
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/ocsp-response' });
      for (let i = 0; i < 4; i += 1) res.write(Buffer.alloc(32 * 1024));
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      await expect(revocationHttp(5000).post(`http://127.0.0.1:${port}/`, new Uint8Array([0x30, 0x00]), 'application/ocsp-request')).rejects.toThrow('too large');
    } finally {
      server.close();
    }
  });

  it('RevocationError names the certificate', () => {
    expect(new RevocationError('x', 'CN=a', true)).toMatchObject({ subject: 'CN=a', revoked: true });
  });
});
