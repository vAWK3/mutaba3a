import { X509Certificate } from 'node:crypto';
import * as asn1js from 'asn1js';
import { toArrayBuffer, type SigningKey } from './cms.js';
import { addDocumentTimestamp } from './document-timestamp.js';
import { appendDss, vriKeyOf, type DssEntry } from './dss.js';
import { signPdf, type SignatureDetails } from './pdf.js';
import { RevocationError, type RevocationSource } from './revocation.js';
import { SigningSetupError } from './retry.js';
import type { Timestamper } from './timestamp.js';
import { checkSignedPdf, type SignatureEntry, type SignatureLevel } from './verify.js';

/**
 * MUT-855, MUT-1865 (design D1, D5, D10): the level a signature leaves at. B-T is MUT-641's signature with its
 * time-stamp; B-LT adds, in an incremental update, the DSS with the revocation data of the signer's and the time-stamp
 * authority's chains; B-LTA adds a document time-stamp over all of that, then the DSS for its own authority.
 * `ISSUING_SIGNATURE_LEVEL=B-T` is the kill switch if a revocation source misbehaves in production.
 */
export const SIGNATURE_LEVELS = ['B-T', 'B-LT', 'B-LTA'] as const satisfies readonly SignatureLevel[];
export type IssuingSignatureLevel = (typeof SIGNATURE_LEVELS)[number];
export const DEFAULT_SIGNATURE_LEVEL: IssuingSignatureLevel = 'B-LTA';
/** MUT-1865 (D10): a document time-stamp authority whose certificate ends sooner than this is logged (originals are kept 7 tax years). */
export const ARCHIVE_TIMESTAMP_HORIZON_MS = 8 * 365 * 86_400_000;

export interface SigningLog {
  warn(details: Record<string, unknown>, message: string): void;
}

export interface PadesOptions {
  level: IssuingSignatureLevel;
  revocation: RevocationSource;
  /** The original (copy 0, kept 7 years) refuses rather than leave at a lower level; a copy degrades and logs. */
  original: boolean;
  log?: SigningLog;
}

const subjects = (chain: readonly Uint8Array[]) => chain.map((c) => new X509Certificate(c).subject.replace(/\n/g, ', '));

/** The DSS entry for one signature: its signer's chain (`signerChain`, when it has one) and its time-stamp's chain. */
async function dssEntryFor(signature: SignatureEntry, signerChain: readonly Uint8Array[] | null, revocation: RevocationSource): Promise<DssEntry> {
  const stamp = signature.timestamp;
  if (!stamp?.genTime || !stamp.certificate) throw new Error('The signature has no time-stamp to anchor its revocation data');
  const signedAt = stamp.genTime;
  const entry: DssEntry = { vriKey: '', certificates: [], ocspResponses: [], crls: [] };
  const merge = (values: Omit<DssEntry, 'vriKey'>) => {
    entry.certificates.push(...values.certificates);
    entry.ocspResponses.push(...values.ocspResponses);
    entry.crls.push(...values.crls);
  };
  if (signerChain) {
    try {
      merge(await revocation.collect(signerChain, { signedAt }));
    } catch (error) {
      // A revoked signer (or one of its issuers) signs nothing more, original or copy: a security event, not an outage.
      if (error instanceof RevocationError && error.revoked) throw new SigningSetupError(`The signing certificate chain is revoked: ${error.message}`, 'CERTIFICATE_REVOKED');
      throw error;
    }
  }
  const tsaChain = [stamp.certificate, ...stamp.certificates.filter((c) => !Buffer.from(c).equals(Buffer.from(stamp.certificate!)))];
  merge(await revocation.collect(tsaChain, { signedAt }));
  return entry;
}

/** B-LT: the signed file with a DSS revision for its (last) document signature. */
export async function addLongTermValidation(signed: Uint8Array, signerChain: readonly Uint8Array[], revocation: RevocationSource): Promise<Uint8Array> {
  const check = checkSignedPdf(signed);
  const signature = check.signatures.filter((s) => s.kind === 'signature').at(-1);
  if (!check.intact || !signature) throw new Error(`The signed file does not verify: ${check.problems.join('; ')}`);
  const entry = await dssEntryFor(signature, signerChain, revocation);
  return appendDss(signed, [{ ...entry, vriKey: vriKeyOf(signature.contents) }]);
}

/** The token in a document time-stamp's /Contents, without the slot's zero padding (its VRI key, as iText computes it). */
function tokenOf(contents: Uint8Array): Uint8Array {
  return contents.subarray(0, asn1js.fromBER(toArrayBuffer(contents)).offset);
}

/**
 * B-LTA (MUT-1865, D10): the B-LT file with a document time-stamp revision, then a DSS revision for the document
 * time-stamp authority's chain (Acrobat shows "LTV enabled" only when the last time-stamp's chain is covered too).
 */
export async function addArchiveTimestamp(longTerm: Uint8Array, timestamper: Timestamper, revocation: RevocationSource, options: { log?: SigningLog; now?: Date } = {}): Promise<Uint8Array> {
  const stamped = await addDocumentTimestamp(longTerm, timestamper);
  const check = checkSignedPdf(stamped);
  const stamp = check.signatures.filter((s) => s.kind === 'document-timestamp').at(-1);
  if (!check.intact || !stamp?.timestamp?.certificate) throw new Error(`The time-stamped file does not verify: ${check.problems.join('; ')}`);
  const tsa = new X509Certificate(stamp.timestamp.certificate);
  const now = options.now ?? new Date();
  if (new Date(tsa.validTo).getTime() < now.getTime() + ARCHIVE_TIMESTAMP_HORIZON_MS) {
    options.log?.warn({ event: 'signature_tsa_short_lived', authority: tsa.subject.replace(/\n/g, ', '), validTo: new Date(tsa.validTo).toISOString() }, 'the document time-stamp authority\'s certificate ends within 8 years: originals need a newer archive time-stamp before then');
  }
  const entry = await dssEntryFor(stamp, null, revocation);
  return appendDss(stamped, [{ ...entry, vriKey: vriKeyOf(tokenOf(stamp.contents)) }]);
}

/**
 * Signs at the configured level. Never returns an unsigned file. When a level can't be reached (a revocation source
 * or the document time-stamp authority down or unverifiable), the original refuses (it would stay lower for good:
 * originals are INSERT-only) and a copy leaves at the level reached with a `signature_ltv_degraded` warning; a revoked
 * signer chain refuses either.
 */
export async function signDocument(pdf: Uint8Array, details: SignatureDetails, key: SigningKey, timestamper: Timestamper, options: PadesOptions): Promise<Uint8Array> {
  const signed = await signPdf(pdf, details, key, timestamper);
  if (options.level === 'B-T') return signed;
  const degrade = (error: unknown, level: 'B-T' | 'B-LT') => {
    if (error instanceof SigningSetupError || options.original) throw error;
    options.log?.warn(
      { event: 'signature_ltv_degraded', level, wanted: options.level, signer: subjects(key.chain.slice(0, 1))[0], reason: error instanceof Error ? error.message : String(error) },
      `issued document copy signed at ${level} instead of ${options.level}; the original would have refused`,
    );
  };
  let longTerm: Uint8Array;
  try {
    longTerm = await addLongTermValidation(signed, key.chain, options.revocation);
  } catch (error) {
    degrade(error, 'B-T');
    return signed;
  }
  if (options.level === 'B-LT') return longTerm;
  try {
    return await addArchiveTimestamp(longTerm, timestamper, options.revocation, options.log ? { log: options.log } : {});
  } catch (error) {
    degrade(error, 'B-LT');
    return longTerm;
  }
}

/**
 * MUT-855 (design D8): the boot check of the signer chain's revocation status. Certificates with nothing to ask are
 * named once (the interim self-issued certificate); a failure is a warning, a revocation an error (and every signing
 * then refuses CERTIFICATE_REVOKED on its own).
 */
export async function signerRevocationStatus(chain: readonly Uint8Array[], revocation: RevocationSource, now: Date): Promise<{ level: 'info' | 'warn' | 'error'; message: string; details: Record<string, unknown> }> {
  try {
    const result = await revocation.collect(chain, { signedAt: now });
    return {
      level: 'info',
      message: result.skipped.length > 0 ? 'signing chain: no revocation source for some certificates (expected for a self-issued certificate or a root)' : 'signing chain: revocation status good',
      details: { checked: result.ocspResponses.length + result.crls.length, noRevocationSource: result.skipped },
    };
  } catch (error) {
    const revoked = error instanceof RevocationError && error.revoked;
    return {
      level: revoked ? 'error' : 'warn',
      message: revoked ? 'the signing certificate chain is REVOKED: issued-document PDFs answer 503 SIGNING_NOT_CONFIGURED (CERTIFICATE_REVOKED) until it is replaced' : 'signing chain: revocation status could not be checked at start',
      details: { reason: error instanceof Error ? error.message : String(error) },
    };
  }
}
