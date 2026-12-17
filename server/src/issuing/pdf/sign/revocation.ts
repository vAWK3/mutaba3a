import { createHash, verify as verifySignature, X509Certificate } from 'node:crypto';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { der, toArrayBuffer } from './cms.js';
import { fetchBinary, type BinaryGet, type BinaryPost, type BinaryReply } from './http.js';
import { withOneRetry } from './retry.js';
import { BUNDLED_TRUST_ANCHORS } from './trust-anchors.js';

/**
 * MUT-855 (PAdES B-LT, design D4-D6): the revocation status of every certificate a signature leans on (the signer's
 * chain, a time-stamp authority's chain), fetched at signing time and kept in the PDF's DSS, so a validator can still
 * prove those certificates were good once they expire or their authority stops answering. CA-agnostic: every URL comes
 * from the certificates themselves (Authority Information Access, CRL distribution points). OCSP first, a CRL when
 * there is no OCSP URL or OCSP fails; every answer is verified before it is kept.
 */

const OCSP_URL_ACCESS = '1.3.6.1.5.5.7.48.1';
const CA_ISSUERS_ACCESS = '1.3.6.1.5.5.7.48.2';
const AIA = '1.3.6.1.5.5.7.1.1';
const CRL_DISTRIBUTION_POINTS = '2.5.29.31';
const OCSP_BASIC = '1.3.6.1.5.5.7.48.1.1';
const EKU_OCSP_SIGNING = '1.3.6.1.5.5.7.3.9';
const SHA1 = '1.3.14.3.2.26';
const SHA256 = '2.16.840.1.101.3.4.2.1';

/** An OCSP reply is a few KB; a CRL can be a few MB. Past these, it isn't read into memory. */
export const MAX_OCSP_REPLY_BYTES = 64 * 1024;
export const MAX_CRL_REPLY_BYTES = 10 * 1024 * 1024;
const MAX_CERTIFICATE_REPLY_BYTES = 64 * 1024;
/** A response may be up to this much older than the time it vouches for (clocks differ), like the TSA's skew. */
export const REVOCATION_CLOCK_SKEW_MS = 10 * 60 * 1000;
/** A verified answer is reused for at most this long (or until its nextUpdate, if sooner). */
export const REVOCATION_CACHE_MS = 60 * 60 * 1000;
const MAX_CHAIN_DEPTH = 6;

/** What a DSS holds for one signature: certificates, OCSP responses (full OCSPResponse, DER) and CRLs (DER). */
export interface RevocationValues {
  certificates: Uint8Array[];
  ocspResponses: Uint8Array[];
  crls: Uint8Array[];
}

export interface ChainRevocation extends RevocationValues {
  /** Certificates with nothing to ask (no OCSP URL, no CRL distribution point): the interim self-issued one, roots. */
  skipped: string[];
}

/** A revocation source that exists but can't vouch: down, unverifiable, unknown, or (revoked) the certificate is revoked. */
export class RevocationError extends Error {
  constructor(
    message: string,
    readonly subject: string,
    readonly revoked = false,
  ) {
    super(message);
    this.name = 'RevocationError';
  }
}

export interface RevocationSource {
  /**
   * The revocation values for `chain` (DER, leaf first; its issuers may be missing and are then fetched from the
   * leaf's caIssuers URL). Every answer must cover `signedAt` (the signature's time-stamp).
   */
  collect(chain: readonly Uint8Array[], options: { signedAt: Date }): Promise<ChainRevocation>;
}

interface Cert {
  der: Uint8Array;
  x509: X509Certificate;
  pki: pkijs.Certificate;
}

const certOf = (bytes: Uint8Array): Cert => ({ der: bytes, x509: new X509Certificate(bytes), pki: pkijs.Certificate.fromBER(toArrayBuffer(bytes)) });
const subjectOf = (cert: Cert) => cert.x509.subject.replace(/\n/g, ', ');
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

/** Whether `issuer` issued `cert`: names chain and the issuer's key verifies the certificate's signature. */
function issued(issuer: Cert, cert: Cert): boolean {
  try {
    return cert.x509.checkIssued(issuer.x509) && cert.x509.verify(issuer.x509.publicKey);
  } catch {
    return false;
  }
}

export const isSelfIssued = (bytes: Uint8Array): boolean => {
  const cert = certOf(bytes);
  return issued(cert, cert);
};

function extensionOf(cert: pkijs.Certificate, id: string): pkijs.Extension | undefined {
  return cert.extensions?.find((e) => e.extnID === id);
}

const httpOnly = (urls: string[]) => urls.filter((url) => /^https?:\/\//i.test(url));

function accessUrls(cert: pkijs.Certificate, method: string): string[] {
  const aia = extensionOf(cert, AIA)?.parsedValue as pkijs.InfoAccess | undefined;
  return httpOnly((aia?.accessDescriptions ?? []).filter((d) => d.accessMethod === method && d.accessLocation.type === 6).map((d) => String(d.accessLocation.value)));
}

export const ocspUrlsOf = (cert: pkijs.Certificate) => accessUrls(cert, OCSP_URL_ACCESS);
const caIssuersUrlsOf = (cert: pkijs.Certificate) => accessUrls(cert, CA_ISSUERS_ACCESS);

/** CRL distribution points over http(s) (RFC 5280: an LDAP point is skipped). */
export function crlUrlsOf(cert: pkijs.Certificate): string[] {
  const points = extensionOf(cert, CRL_DISTRIBUTION_POINTS)?.parsedValue as pkijs.CRLDistributionPoints | undefined;
  const names = (points?.distributionPoints ?? []).flatMap((p) => (Array.isArray(p.distributionPoint) ? p.distributionPoint : []));
  return httpOnly(names.filter((n) => n.type === 6).map((n) => String(n.value)));
}

const hashOf = (algorithm: 'sha1' | 'sha256', bytes: Uint8Array) => new Uint8Array(createHash(algorithm).update(bytes).digest());
const issuerNameDer = (cert: pkijs.Certificate) => der(cert.issuer.toSchema());
const subjectKeyBits = (cert: pkijs.Certificate) => new Uint8Array(cert.subjectPublicKeyInfo.subjectPublicKey.valueBlock.valueHexView);

/** The CertID that names `cert` to an OCSP responder. SHA-1 by default: most responders answer only that (design §5). */
export function certIdOf(cert: pkijs.Certificate, issuer: pkijs.Certificate, algorithm: 'sha1' | 'sha256' = 'sha1'): pkijs.CertID {
  return new pkijs.CertID({
    hashAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: algorithm === 'sha1' ? SHA1 : SHA256, algorithmParams: new asn1js.Null() }),
    issuerNameHash: new asn1js.OctetString({ valueHex: toArrayBuffer(hashOf(algorithm, issuerNameDer(cert))) }),
    issuerKeyHash: new asn1js.OctetString({ valueHex: toArrayBuffer(hashOf(algorithm, subjectKeyBits(issuer))) }),
    serialNumber: cert.serialNumber,
  });
}

/** An RFC 6960 request for one certificate, without a nonce (design D4: cached responders ignore or refuse it). */
export function ocspRequestFor(cert: pkijs.Certificate, issuer: pkijs.Certificate): Uint8Array {
  const request = new pkijs.OCSPRequest();
  request.tbsRequest.requestList = [new pkijs.Request({ reqCert: certIdOf(cert, issuer) })];
  return der(request.toSchema(true));
}

const SIGNATURE_HASHES: Readonly<Record<string, 'sha1' | 'sha256' | 'sha384' | 'sha512'>> = {
  '1.2.840.113549.1.1.5': 'sha1',
  '1.2.840.113549.1.1.11': 'sha256',
  '1.2.840.113549.1.1.12': 'sha384',
  '1.2.840.113549.1.1.13': 'sha512',
  '1.2.840.10045.4.1': 'sha1',
  '1.2.840.10045.4.3.2': 'sha256',
  '1.2.840.10045.4.3.3': 'sha384',
  '1.2.840.10045.4.3.4': 'sha512',
};

/** Whether `signer`'s key made `signature` over `data` with `algorithm` (RSA PKCS #1 v1.5 or ECDSA). */
function signedBy(signer: X509Certificate, algorithm: string, data: Uint8Array, signature: Uint8Array): boolean {
  const hash = SIGNATURE_HASHES[algorithm];
  if (!hash) return false;
  try {
    return verifySignature(hash, data, signer.publicKey, signature);
  } catch {
    return false;
  }
}

const sameCertId = (a: pkijs.CertID, b: pkijs.CertID) =>
  a.hashAlgorithm.algorithmId === b.hashAlgorithm.algorithmId &&
  sameBytes(new Uint8Array(a.issuerNameHash.valueBlock.valueHexView), new Uint8Array(b.issuerNameHash.valueBlock.valueHexView)) &&
  sameBytes(new Uint8Array(a.issuerKeyHash.valueBlock.valueHexView), new Uint8Array(b.issuerKeyHash.valueBlock.valueHexView)) &&
  a.serialNumber.isEqual(b.serialNumber);

export interface VerifiedStatus {
  thisUpdate: Date;
  nextUpdate: Date | null;
  /** A delegated responder's own certificate, which goes into the DSS too. */
  responder: Uint8Array | null;
}

/**
 * Checks an OCSP response for `cert` (issued by `issuer`) and returns when it was made; throws a RevocationError
 * unless it is a verified "good" that covers `signedAt`. Signed by the issuer itself or by a responder the issuer
 * delegated (id-kp-OCSPSigning, issued by that issuer).
 */
export function verifyOcspResponse(response: Uint8Array, cert: Uint8Array, issuer: Uint8Array, options: { signedAt: Date; now: Date }): VerifiedStatus {
  const subject = subjectOf(certOf(cert));
  const fail = (why: string, revoked = false) => new RevocationError(`OCSP for ${subject}: ${why}`, subject, revoked);
  let basic: pkijs.BasicOCSPResponse;
  try {
    const outer = pkijs.OCSPResponse.fromBER(toArrayBuffer(response));
    if (outer.responseStatus.valueBlock.valueDec !== 0) throw fail(`the responder answered status ${outer.responseStatus.valueBlock.valueDec}`);
    if (!outer.responseBytes || outer.responseBytes.responseType !== OCSP_BASIC) throw fail('not a basic response');
    basic = pkijs.BasicOCSPResponse.fromBER(toArrayBuffer(new Uint8Array(outer.responseBytes.response.valueBlock.valueHexView)));
  } catch (error) {
    if (error instanceof RevocationError) throw error;
    throw fail(`the response can't be read (${error instanceof Error ? error.message : String(error)})`);
  }
  const issuerCert = certOf(issuer);
  const subjectCert = certOf(cert);
  const tbs = basic.tbsResponseData.tbsView;
  const signature = new Uint8Array(basic.signature.valueBlock.valueHexView);
  const algorithm = basic.signatureAlgorithm.algorithmId;
  let responder: Uint8Array | null = null;
  if (!signedBy(issuerCert.x509, algorithm, tbs, signature)) {
    const delegate = (basic.certs ?? []).map((c) => certOf(der(c.toSchema()))).find((c) => signedBy(c.x509, algorithm, tbs, signature));
    if (!delegate) throw fail('the response is not signed by the issuer or a responder it names');
    if (!issued(issuerCert, delegate)) throw fail('the responder was not certified by the issuer');
    if (!(delegate.x509.keyUsage ?? []).includes(EKU_OCSP_SIGNING)) throw fail('the responder is not certified for OCSP signing');
    const producedAt = basic.tbsResponseData.producedAt;
    if (producedAt < new Date(delegate.x509.validFrom) || producedAt > new Date(delegate.x509.validTo)) throw fail('the responder certificate was not valid when it answered');
    responder = delegate.der;
  }
  const algorithms = new Set(basic.tbsResponseData.responses.map((r) => r.certID.hashAlgorithm.algorithmId));
  const single = basic.tbsResponseData.responses.find((r) =>
    [...algorithms].some((id) => (id === SHA1 || id === SHA256) && sameCertId(r.certID, certIdOf(subjectCert.pki, issuerCert.pki, id === SHA1 ? 'sha1' : 'sha256'))),
  );
  if (!single) throw fail('the response is about another certificate');
  const status = (single.certStatus as asn1js.BaseBlock).idBlock.tagNumber;
  if (status === 1) throw fail('the certificate is revoked', true);
  if (status !== 0) throw fail('the responder does not know the certificate');
  const nextUpdate = single.nextUpdate ?? null;
  checkCovers(single.thisUpdate, nextUpdate, options, (why) => fail(why));
  return { thisUpdate: single.thisUpdate, nextUpdate, responder };
}

/**
 * An answer vouches for the signing time when it was made no later than now (allowing for skew) and is still current
 * at the signing time: its nextUpdate is after it, or (with no nextUpdate) it was made at or after it.
 */
function checkCovers(thisUpdate: Date, nextUpdate: Date | null, options: { signedAt: Date; now: Date }, fail: (why: string) => Error): void {
  if (thisUpdate.getTime() > options.now.getTime() + REVOCATION_CLOCK_SKEW_MS) throw fail('the answer is dated in the future');
  if (nextUpdate ? nextUpdate <= options.signedAt : thisUpdate.getTime() < options.signedAt.getTime() - REVOCATION_CLOCK_SKEW_MS) throw fail('the answer is older than the signature');
}

/** Checks a CRL from `issuer` and that `cert` isn't on it; throws a RevocationError otherwise. */
export function verifyCrl(crlDer: Uint8Array, cert: Uint8Array, issuer: Uint8Array, options: { signedAt: Date; now: Date }): VerifiedStatus {
  const subjectCert = certOf(cert);
  const subject = subjectOf(subjectCert);
  const fail = (why: string, revoked = false) => new RevocationError(`CRL for ${subject}: ${why}`, subject, revoked);
  let crl: pkijs.CertificateRevocationList;
  try {
    crl = pkijs.CertificateRevocationList.fromBER(toArrayBuffer(crlDer));
  } catch (error) {
    throw fail(`the CRL can't be read (${error instanceof Error ? error.message : String(error)})`);
  }
  const issuerCert = certOf(issuer);
  if (!crl.issuer.isEqual(issuerCert.pki.subject)) throw fail('the CRL is from another issuer');
  if (!signedBy(issuerCert.x509, crl.signatureAlgorithm.algorithmId, crl.tbsView, new Uint8Array(crl.signatureValue.valueBlock.valueHexView))) throw fail('the CRL is not signed by its issuer');
  if ((crl.revokedCertificates ?? []).some((r) => r.userCertificate.isEqual(subjectCert.pki.serialNumber))) throw fail('the certificate is revoked', true);
  const thisUpdate = crl.thisUpdate.value;
  const nextUpdate = crl.nextUpdate?.value ?? null;
  checkCovers(thisUpdate, nextUpdate, options, (why) => fail(why));
  return { thisUpdate, nextUpdate, responder: null };
}

export interface RevocationHttp {
  /** An OCSP request (capped at MAX_OCSP_REPLY_BYTES). */
  post: BinaryPost;
  /** A CRL (capped at MAX_CRL_REPLY_BYTES). */
  getCrl: BinaryGet;
  /** An issuer certificate from a caIssuers URL. */
  getCertificate: BinaryGet;
}

export function revocationHttp(timeoutMs: number): RevocationHttp {
  const get = (maxBytes: number, what: string): BinaryGet => (url) => fetchBinary(url, { method: 'GET' }, { timeoutMs, maxBytes, what });
  return {
    post: (url, body, contentType) => fetchBinary(url, { method: 'POST', body, contentType }, { timeoutMs, maxBytes: MAX_OCSP_REPLY_BYTES, what: 'OCSP' }),
    getCrl: get(MAX_CRL_REPLY_BYTES, 'CRL'),
    getCertificate: get(MAX_CERTIFICATE_REPLY_BYTES, 'issuer certificate'),
  };
}

const okBody = (reply: BinaryReply, what: string): Uint8Array => {
  if (reply.status !== 200) throw new Error(`The ${what} answered ${reply.status}`);
  return reply.body;
};

/** A certificate from a caIssuers URL: DER, PEM, or a degenerate PKCS #7 (the first certificate). */
function certificateFrom(body: Uint8Array): Uint8Array {
  const text = Buffer.from(body).toString('latin1');
  const pem = /-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/.exec(text);
  if (pem) return new Uint8Array(Buffer.from(pem[1]!.replace(/\s+/g, ''), 'base64'));
  try {
    const info = pkijs.ContentInfo.fromBER(toArrayBuffer(body));
    const first = new pkijs.SignedData({ schema: info.content }).certificates?.find((c): c is pkijs.Certificate => c instanceof pkijs.Certificate);
    if (first) return der(first.toSchema());
  } catch {
    // Not PKCS #7: plain DER.
  }
  return body;
}

interface Cached {
  kind: 'ocsp' | 'crl';
  bytes: Uint8Array;
  status: VerifiedStatus;
  until: number;
}

export interface RevocationSourceOptions {
  http: RevocationHttp;
  now?: () => Date;
  pause?: (ms: number) => Promise<void>;
  /** Self-signed roots tried as an issuer after the chain, before caIssuers URLs (MUT-2101). Defaults to the bundled set. */
  anchors?: readonly Uint8Array[];
}

/** D4-D6: OCSP first, CRL fallback, one retry per fetch, verified answers cached per certificate for up to an hour. */
export function revocationSource(options: RevocationSourceOptions): RevocationSource {
  const now = options.now ?? (() => new Date());
  const cache = new Map<string, Cached>();
  const retry = <T>(attempt: () => Promise<T>) => withOneRetry(attempt, options.pause);
  const anchors = (options.anchors ?? BUNDLED_TRUST_ANCHORS).map(certOf);

  async function issuerOf(cert: Cert, pool: Cert[]): Promise<Cert | null> {
    const known = pool.find((p) => p !== cert && issued(p, cert)) ?? anchors.find((a) => issued(a, cert));
    if (known) return known;
    for (const url of caIssuersUrlsOf(cert.pki)) {
      try {
        const candidate = certOf(certificateFrom(await retry(async () => okBody(await options.http.getCertificate(url), 'CA issuers URL'))));
        if (issued(candidate, cert)) return candidate;
      } catch {
        // Try the next URL; with none left, the certificate's status can't be asked (below).
      }
    }
    return null;
  }

  async function statusOf(cert: Cert, issuer: Cert, signedAt: Date): Promise<Cached> {
    const key = `${Buffer.from(hashOf('sha256', subjectKeyBits(issuer.pki))).toString('hex')}:${cert.x509.serialNumber}`;
    const at = now();
    const cached = cache.get(key);
    const covers = (c: Cached) => (c.status.nextUpdate ? c.status.nextUpdate > signedAt : c.status.thisUpdate.getTime() >= signedAt.getTime() - REVOCATION_CLOCK_SKEW_MS);
    if (cached && cached.until > at.getTime() && covers(cached)) return cached;
    const remember = (entry: Omit<Cached, 'until'>): Cached => {
      const until = Math.min(entry.status.nextUpdate?.getTime() ?? Infinity, at.getTime() + REVOCATION_CACHE_MS);
      const kept = { ...entry, until };
      cache.set(key, kept);
      return kept;
    };
    const problems: string[] = [];
    for (const url of ocspUrlsOf(cert.pki)) {
      try {
        const bytes = await retry(async () => okBody(await options.http.post(url, ocspRequestFor(cert.pki, issuer.pki), 'application/ocsp-request'), 'OCSP responder'));
        return remember({ kind: 'ocsp', bytes, status: verifyOcspResponse(bytes, cert.der, issuer.der, { signedAt, now: at }) });
      } catch (error) {
        if (error instanceof RevocationError && error.revoked) throw error;
        problems.push(error instanceof Error ? error.message : String(error));
      }
    }
    for (const url of crlUrlsOf(cert.pki)) {
      try {
        const bytes = await retry(async () => okBody(await options.http.getCrl(url), 'CRL distribution point'));
        return remember({ kind: 'crl', bytes, status: verifyCrl(bytes, cert.der, issuer.der, { signedAt, now: at }) });
      } catch (error) {
        if (error instanceof RevocationError && error.revoked) throw error;
        problems.push(error instanceof Error ? error.message : String(error));
      }
    }
    throw new RevocationError(`No revocation source vouched for ${subjectOf(cert)}: ${problems.join('; ')}`, subjectOf(cert));
  }

  return {
    async collect(chain, { signedAt }) {
      const pool = chain.map(certOf);
      const out: ChainRevocation = { certificates: [], ocspResponses: [], crls: [], skipped: [] };
      const add = (list: Uint8Array[], bytes: Uint8Array) => {
        if (!list.some((b) => sameBytes(b, bytes))) list.push(bytes);
      };
      let current: Cert | undefined = pool[0];
      for (let depth = 0; current && depth < MAX_CHAIN_DEPTH; depth += 1) {
        add(out.certificates, current.der);
        if (issued(current, current)) break; // a root: trusted as itself, nothing to ask
        const hasSource = ocspUrlsOf(current.pki).length > 0 || crlUrlsOf(current.pki).length > 0;
        const issuer = await issuerOf(current, pool);
        if (!hasSource) out.skipped.push(subjectOf(current));
        else if (!issuer) throw new RevocationError(`The issuer of ${subjectOf(current)} is not in the chain and can't be fetched`, subjectOf(current));
        else {
          const status = await statusOf(current, issuer, signedAt);
          add(status.kind === 'ocsp' ? out.ocspResponses : out.crls, status.bytes);
          if (status.status.responder) add(out.certificates, status.status.responder);
        }
        if (issuer && !pool.includes(issuer)) pool.push(issuer);
        current = issuer ?? undefined;
      }
      return out;
    },
  };
}
