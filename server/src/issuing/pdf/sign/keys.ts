import { createPublicKey, generateKeyPair, sign as signBytes, X509Certificate, type KeyObject } from 'node:crypto';
import { promisify } from 'node:util';
import { GoogleAuth } from 'google-auth-library';
import { certificateRequest, issueCertificate } from './certificates.js';
import { answerOcspRequest } from './revocation-authority.js';
import { pemCertificates, sha256, toPem, type SigningKey } from './cms.js';
import { SigningSetupError, withOneRetry } from './retry.js';

/**
 * MUT-641 (ADR-265): where the signing key lives. Two kinds:
 * - development: a throwaway authority made in this process on first use (a root, a document signer under it and a
 *   time-stamp authority under it). Nothing is written anywhere; every restart makes new keys. Refused in production.
 * - Cloud KMS: the key stays in KMS (an HSM-protected key in production); the service account may only sign with it
 *   (roles/cloudkms.signer), never export it. The certificate chain the certifying authority issued for it is public
 *   and comes from configuration.
 */

const generate = promisify(generateKeyPair);

export interface DevAuthority {
  signer: SigningKey;
  timestampAuthority: SigningKey;
  /** MUT-855: the root's own key (it answers OCSP for what it issued, and tests issue responders and CRLs with it). */
  root: SigningKey;
  /** Issues a document-signing certificate under the development root for another key (tests stand KMS in with it). */
  certify(publicKey: KeyObject): Promise<Uint8Array[]>;
  /** MUT-855 (design D7): the development OCSP responder at DEV_OCSP_URL: the root answers "good" for everything. */
  ocsp(request: Uint8Array): Promise<Uint8Array>;
}

/** MUT-855: the OCSP URL in the development certificates; `.invalid` never resolves, the dev revocation source answers it. */
export const DEV_OCSP_URL = 'http://mtb3a-dev-ocsp.invalid/';

const DEV_ORGANIZATION = 'MTB3A development (not for production)';
const spkiOf = (key: KeyObject) => new Uint8Array(key.export({ type: 'spki', format: 'der' }));

function localKey(privateKey: KeyObject, chain: Uint8Array[]): SigningKey {
  return { chain, sign: async (data) => new Uint8Array(signBytes('sha256', data, privateKey)) };
}

async function makeDevAuthority(): Promise<DevAuthority> {
  const rsa = () => generate('rsa', { modulusLength: 2048 });
  const [root, signer, tsa] = await Promise.all([rsa(), rsa(), rsa()]);
  // Wide on purpose: tests sign at fixed clocks in the past. Throwaway, and refused in production.
  const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
  const validFrom = new Date(Date.now() - 10 * YEAR_MS);
  const validTo = new Date(Date.now() + YEAR_MS);
  // MUT-855: the time-stamp authority outlives the signer (as real ones do), so a B-LT file still validates after the
  // signer's certificate ends; the root outlives both. MUT-1865: past the 8-year archive horizon, so development
  // signing doesn't warn signature_tsa_short_lived on every file.
  const tsaValidTo = new Date(Date.now() + 9 * YEAR_MS);
  const rootValidTo = new Date(Date.now() + 12 * YEAR_MS);
  const rootName = { commonName: 'MTB3A development root', organization: DEV_ORGANIZATION };
  const signWithRoot = async (tbs: Uint8Array) => new Uint8Array(signBytes('sha256', tbs, root.privateKey));
  const rootCert = await issueCertificate({ subject: rootName, publicKey: spkiOf(root.publicKey), issuer: null, kind: 'root', validFrom, validTo: rootValidTo, issuerKeyAlgorithm: 'RSA', sign: signWithRoot });
  const issuer = { name: rootName, publicKey: spkiOf(root.publicKey) };
  const certify = async (publicKey: KeyObject, kind: 'signer' | 'timestamp' = 'signer') => [
    await issueCertificate({
      subject: { commonName: kind === 'signer' ? 'MTB3A development document signing' : 'MTB3A development time-stamping', organization: DEV_ORGANIZATION },
      publicKey: spkiOf(publicKey),
      issuer,
      kind,
      validFrom,
      validTo: kind === 'timestamp' ? tsaValidTo : validTo,
      issuerKeyAlgorithm: 'RSA',
      sign: signWithRoot,
      revocation: { ocspUrl: DEV_OCSP_URL },
    }),
    rootCert,
  ];
  const rootKey = localKey(root.privateKey, [rootCert]);
  return {
    signer: localKey(signer.privateKey, await certify(signer.publicKey)),
    timestampAuthority: localKey(tsa.privateKey, await certify(tsa.publicKey, 'timestamp')),
    root: rootKey,
    certify: (publicKey) => certify(publicKey),
    ocsp: (request) => answerOcspRequest(request, { responder: rootKey }),
  };
}

let devAuthority: Promise<DevAuthority> | null = null;

/** The development authority, made once per process on first use (three RSA keys: well under a second). */
export function devSigningAuthority(): Promise<DevAuthority> {
  devAuthority ??= makeDevAuthority().catch((error: unknown) => {
    devAuthority = null;
    throw error;
  });
  return devAuthority;
}

/** Cloud KMS over REST as the service's own account (Cloud Run's metadata server, or ADC on an operator's machine). */
export interface KmsApi {
  get(url: string): Promise<unknown>;
  post(url: string, body: Record<string, unknown>): Promise<unknown>;
}

const KMS = 'https://cloudkms.googleapis.com/v1';

export function googleKms(timeoutMs: number): KmsApi {
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloudkms'] });
  const request = async (url: string, method: 'GET' | 'POST', data?: Record<string, unknown>) => {
    const client = await auth.getClient();
    return (await client.request({ url, method, ...(data ? { data } : {}), timeout: timeoutMs })).data;
  };
  return { get: (url) => request(url, 'GET'), post: (url, body) => request(url, 'POST', body) };
}

/** KMS signs the SHA-256 of `data` (only the digest leaves this process); a transient failure gets one more try. */
function kmsSign(kms: KmsApi, keyVersion: string, data: Uint8Array): Promise<Uint8Array> {
  return withOneRetry(() => kmsSignOnce(kms, keyVersion, data));
}

/**
 * KMS's own refusals (400 a disabled or destroyed key version, 403 no signer role, 404 no such key) are setup
 * problems: retrying can't fix them, and the 503 should say so. Anything else (a timeout, a 5xx) is transient.
 */
const KMS_SETUP_STATUSES = new Set([400, 403, 404]);

async function kmsSignOnce(kms: KmsApi, keyVersion: string, data: Uint8Array): Promise<Uint8Array> {
  let answer: unknown;
  try {
    answer = await kms.post(`${KMS}/${keyVersion}:asymmetricSign`, { digest: { sha256: Buffer.from(sha256(data)).toString('base64') } });
  } catch (error) {
    const status = (error as { status?: unknown; response?: { status?: unknown } } | null)?.response?.status ?? (error as { status?: unknown } | null)?.status;
    if (typeof status === 'number' && KMS_SETUP_STATUSES.has(status)) throw new SigningSetupError(`Cloud KMS refused to sign with ${keyVersion} (${status})`, 'KEY_UNAVAILABLE');
    throw error;
  }
  const signature = (answer as { signature?: unknown } | null)?.signature;
  if (typeof signature !== 'string' || signature.length === 0) throw new Error('Cloud KMS answered without a signature');
  return new Uint8Array(Buffer.from(signature, 'base64'));
}

/** The algorithms this signer speaks: PKCS #1 v1.5 or P-256, both over SHA-256 (what cms.ts declares). */
const KMS_ALGORITHMS: Readonly<Record<string, 'RSA' | 'EC'>> = {
  RSA_SIGN_PKCS1_2048_SHA256: 'RSA',
  RSA_SIGN_PKCS1_3072_SHA256: 'RSA',
  RSA_SIGN_PKCS1_4096_SHA256: 'RSA',
  EC_SIGN_P256_SHA256: 'EC',
};

export interface KmsSigningKeyOptions {
  /** projects/…/locations/…/keyRings/…/cryptoKeys/…/cryptoKeyVersions/N */
  keyVersion: string;
  /** The certificate for the KMS key (a certifying authority's, or the interim self-issued one), then its issuers (PEM). */
  chainPem: string;
  timeoutMs: number;
  /** Tests hand in their own; the service uses its own account. */
  kms?: KmsApi;
}

/**
 * MUT-641 (review): the chain as configured: every certificate parses and the first is the signer's own, not a CA's
 * (some authorities ship the chain root first). A wrong chain stops the server at boot, before any original is spent.
 */
export function signingChain(chainPem: string): X509Certificate[] {
  const chain = pemCertificates(chainPem);
  if (chain.length === 0) throw new SigningSetupError('The signing certificate chain holds no certificate', 'CHAIN_INVALID');
  const parsed = chain.map((der, i) => {
    try {
      return new X509Certificate(der);
    } catch {
      throw new SigningSetupError(`Certificate ${i + 1} of the signing chain can't be read`, 'CHAIN_INVALID');
    }
  });
  if (parsed[0]!.ca) throw new SigningSetupError('The signing chain starts with a CA certificate: put the signer\'s own certificate first, then its issuers', 'CHAIN_INVALID');
  parsed.slice(1).forEach((issuer, i) => {
    if (!parsed[i]!.checkIssued(issuer)) throw new SigningSetupError(`Certificate ${i + 2} of the signing chain didn't issue certificate ${i + 1}: list the chain signer first, then each issuer`, 'CHAIN_INVALID');
  });
  return parsed;
}

/** A Cloud KMS asymmetric key (RSA_SIGN_PKCS1_*_SHA256 or EC_SIGN_P256_SHA256): KMS signs the digest; no key leaves it. */
export function kmsSigningKey(options: KmsSigningKeyOptions): SigningKey {
  signingChain(options.chainPem);
  const chain = pemCertificates(options.chainPem);
  const kms = options.kms ?? googleKms(options.timeoutMs);
  return { chain, sign: (data) => kmsSign(kms, options.keyVersion, data) };
}

export interface InterimCertificateOptions {
  keyVersion: string;
  /** The business that signs: the software house's legal name (Narabnd Studio Ltd, MUT-700 D6), as the certifying authority will certify it later. */
  organization: string;
  validFrom: Date;
  validTo: Date;
  kms: KmsApi;
}

/** The KMS key's public key and which of this signer's algorithms it uses. */
async function kmsPublicKey(kms: KmsApi, keyVersion: string): Promise<{ publicKey: KeyObject; keyAlgorithm: 'RSA' | 'EC'; algorithm: string }> {
  const key = (await kms.get(`${KMS}/${keyVersion}/publicKey`)) as { pem?: unknown; algorithm?: unknown } | null;
  if (typeof key?.pem !== 'string' || typeof key.algorithm !== 'string') throw new Error('Cloud KMS answered without the public key');
  const keyAlgorithm = KMS_ALGORITHMS[key.algorithm];
  if (!keyAlgorithm) throw new Error(`The key's algorithm ${key.algorithm} isn't one this signer uses (${Object.keys(KMS_ALGORITHMS).join(', ')})`);
  return { publicKey: createPublicKey(key.pem), keyAlgorithm, algorithm: key.algorithm };
}

/**
 * MUT-641 (ADR-265, Basel 2026-11-22): the interim certificate. Until a registered certifying authority certifies the
 * KMS key, the key certifies itself: a self-issued document-signing certificate in the business's name, signed inside
 * KMS. Readers verify the signature and that nothing changed, but show the signer as not trusted. When the authority's
 * certificate arrives (from a CSR of the same key), only ISSUING_SIGNING_CERT_CHAIN changes.
 */
export async function interimCertificate(options: InterimCertificateOptions): Promise<{ pem: string; fingerprint: string; algorithm: string }> {
  const { publicKey, keyAlgorithm, algorithm } = await kmsPublicKey(options.kms, options.keyVersion);
  const certificate = await issueCertificate({
    subject: { commonName: `${options.organization} document signing (self-issued)`, organization: options.organization },
    publicKey: new Uint8Array(publicKey.export({ type: 'spki', format: 'der' })),
    issuer: null,
    kind: 'signer',
    validFrom: options.validFrom,
    validTo: options.validTo,
    issuerKeyAlgorithm: keyAlgorithm,
    sign: (tbs) => kmsSign(options.kms, options.keyVersion, tbs),
  });
  const x509 = new X509Certificate(certificate);
  if (!x509.verify(publicKey)) throw new Error('Cloud KMS signed the certificate with another key');
  return { pem: toPem(certificate), fingerprint: x509.fingerprint256, algorithm };
}

export interface KmsCertificateRequestOptions {
  keyVersion: string;
  /** The legal name the authority certifies (O and, unless commonName says otherwise, CN). */
  organization: string;
  commonName?: string;
  /** The company number (ח.פ.), in the subject's serialNumber. */
  companyNumber?: string;
  kms: KmsApi;
}

/**
 * MUT-641 (ADR-265): the certificate request (CSR) a certifying authority needs to certify the production KMS key. KMS
 * signs it, so the request proves the key is held without the key ever leaving. When the authority answers, its
 * certificate (then its chain) replaces the interim one in ISSUING_SIGNING_CERT_CHAIN; nothing else changes.
 */
export async function kmsCertificateRequest(options: KmsCertificateRequestOptions): Promise<{ pem: string; algorithm: string }> {
  const { publicKey, keyAlgorithm, algorithm } = await kmsPublicKey(options.kms, options.keyVersion);
  const request = await certificateRequest({
    subject: { commonName: options.commonName ?? options.organization, organization: options.organization, ...(options.companyNumber ? { serialNumber: options.companyNumber } : {}) },
    publicKey: new Uint8Array(publicKey.export({ type: 'spki', format: 'der' })),
    keyAlgorithm,
    sign: (tbs) => kmsSign(options.kms, options.keyVersion, tbs),
  });
  return { pem: toPem(request, 'CERTIFICATE REQUEST'), algorithm };
}
