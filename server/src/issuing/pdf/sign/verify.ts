import { createHash, X509Certificate } from 'node:crypto';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { PDFArray, PDFDict, PDFName, PDFRef } from 'pdf-lib';
import { OID, sha256, toArrayBuffer, verifyWith } from './cms.js';
import { RevocationError, verifyCrl, verifyOcspResponse } from './revocation.js';
import { ObjectReader, revisionEndingAt, revisionsOf, type Revision } from './revisions.js';

/**
 * MUT-641 (ADR-265): checks a signed PDF the way a validator's integrity step does: the byte ranges cover the whole
 * file but the signature, their digest is the signed one, the signature is the certificate's, and the time-stamp
 * token is over this signature and signed by its authority. Trust in the certificates is the validator's own (Acrobat,
 * EU DSS); this answers "is it intact and whose is it". Used by the tests and the evidence script.
 */
export type SignatureLevel = 'B-T' | 'B-LT' | 'B-LTA';

/** MUT-855: one signature in the file: the document signature (CAdES) or a document time-stamp (RFC 3161). */
export interface SignatureEntry {
  kind: 'signature' | 'document-timestamp';
  problems: string[];
  /** Offset just past the last byte it covers (a revision's end). */
  coveredTo: number;
  /** The decoded /Contents (zero padding included). */
  contents: Uint8Array;
  /** The signer's certificate (the document signer's, or the time-stamp authority's for a document time-stamp). */
  certificate: Uint8Array | null;
  /** The certificates the CMS carries (the signer's chain). */
  certificates: Uint8Array[];
  /** The time-stamp: the signature's own, or the document time-stamp itself. */
  timestamp: { genTime: Date | null; certificate: Uint8Array | null; certificates: Uint8Array[] } | null;
}

export interface SignatureCheck {
  intact: boolean;
  problems: string[];
  /** MUT-855: B-T (signature time-stamp), B-LT (and a DSS), B-LTA (and a document time-stamp after it). */
  level: SignatureLevel | null;
  signatures: SignatureEntry[];
  signer: string | null;
  /** The time-stamp authority's time, or null without a token. */
  timestampedAt: Date | null;
  timestampAuthority: string | null;
  subFilter: string | null;
  reason: string | null;
}

interface SignerCheck {
  problems: string[];
  certificate: Uint8Array | null;
  signature: Uint8Array;
  signerInfo: pkijs.SignerInfo;
}

const bytesOf = (view: { valueBlock: { valueHexView: Uint8Array } }) => new Uint8Array(view.valueBlock.valueHexView);
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

function attribute(attrs: pkijs.SignedAndUnsignedAttributes | undefined, type: string): asn1js.AsnType | undefined {
  return attrs?.attributes.find((a) => a.type === type)?.values[0];
}

/** Digests a signer may use: ours is always SHA-256; a time-stamp authority may sign its token with SHA-384 or -512. */
const DIGESTS: Readonly<Record<string, 'sha256' | 'sha384' | 'sha512'>> = {
  [OID.sha256]: 'sha256',
  '2.16.840.1.101.3.4.2.2': 'sha384',
  '2.16.840.1.101.3.4.2.3': 'sha512',
};
const SIGNING_CERTIFICATE_V1 = '1.2.840.113549.1.9.16.2.12';

/** The certificate hash an ESS signing-certificate attribute names (v1: SHA-1; v2: its own algorithm, SHA-256 by default). */
function essCertificateHash(attrs: pkijs.SignedAndUnsignedAttributes, certificate: Uint8Array): boolean {
  const v2 = attribute(attrs, OID.signingCertificateV2) as asn1js.Sequence | undefined;
  const v1 = attribute(attrs, SIGNING_CERTIFICATE_V1) as asn1js.Sequence | undefined;
  const essCertId = ((v2 ?? v1)?.valueBlock.value[0] as asn1js.Sequence | undefined)?.valueBlock.value[0] as asn1js.Sequence | undefined;
  if (!essCertId) return false;
  const parts = essCertId.valueBlock.value;
  const named = parts[0] instanceof asn1js.Sequence ? (parts[0].valueBlock.value[0] as asn1js.ObjectIdentifier).valueBlock.toString() : null;
  const hash = parts.find((p): p is asn1js.OctetString => p instanceof asn1js.OctetString);
  if (!hash) return false;
  const algorithm = v2 ? (named ? DIGESTS[named] : 'sha256') : 'sha1';
  return Boolean(algorithm) && same(bytesOf(hash), new Uint8Array(createHash(algorithm!).update(certificate).digest()));
}

/** One SignedData's only signer: the content it signed, its signature, its certificate hash. */
function checkSigner(signed: pkijs.SignedData, content: Uint8Array, options: { sha256Only: boolean }): SignerCheck {
  const problems: string[] = [];
  const signerInfo = signed.signerInfos[0];
  if (!signerInfo || !signerInfo.signedAttrs) throw new Error('No signer');
  const digest = DIGESTS[signerInfo.digestAlgorithm.algorithmId];
  if (!digest || (options.sha256Only && digest !== 'sha256')) problems.push('the digest is not SHA-256');
  const hash = digest ?? 'sha256';
  const contentType = attribute(signerInfo.signedAttrs, OID.contentType);
  if (!(contentType instanceof asn1js.ObjectIdentifier) || contentType.valueBlock.toString() !== signed.encapContentInfo.eContentType) problems.push('the signed content type is not the content');
  const signature = bytesOf(signerInfo.signature);
  const messageDigest = attribute(signerInfo.signedAttrs, OID.messageDigest) as asn1js.OctetString | undefined;
  if (!messageDigest || !same(bytesOf(messageDigest), new Uint8Array(createHash(hash).update(content).digest()))) problems.push('the content does not match the signed digest');

  const sid = signerInfo.sid as pkijs.IssuerAndSerialNumber;
  const certificates = (signed.certificates ?? []).filter((c): c is pkijs.Certificate => c instanceof pkijs.Certificate);
  const leaf = certificates.find((c) => c.issuer.isEqual(sid.issuer) && c.serialNumber.isEqual(sid.serialNumber));
  const certificate = leaf ? new Uint8Array(leaf.toSchema(false).toBER(false)) : null;
  if (!certificate) {
    problems.push('the signer certificate is missing');
    return { problems, certificate, signature, signerInfo };
  }
  if (!verifyWith(certificate, new Uint8Array(signerInfo.signedAttrs.encodedValue), signature, hash)) problems.push('the signature does not verify');
  if (!essCertificateHash(signerInfo.signedAttrs, certificate)) problems.push('the signing-certificate attribute does not name the signer');
  return { problems, certificate, signature, signerInfo };
}

function certificatesOf(signed: pkijs.SignedData): Uint8Array[] {
  return (signed.certificates ?? []).filter((c): c is pkijs.Certificate => c instanceof pkijs.Certificate).map((c) => new Uint8Array(c.toSchema(false).toBER(false)));
}

function subjectOf(certificate: Uint8Array | null): string | null {
  return certificate ? new X509Certificate(certificate).subject : null;
}

const EKU_TIME_STAMPING = '1.3.6.1.5.5.7.3.8';

export interface TimestampCheck {
  problems: string[];
  genTime: Date | null;
  authority: string | null;
  /** MUT-855: the authority's certificate and every certificate the token carries (its chain, for the DSS). */
  certificate: Uint8Array | null;
  certificates: Uint8Array[];
}

/**
 * MUT-641 (review): an RFC 3161 time-stamp token over a signature (`signatureDigest` is its SHA-256): a SignedData holding a TSTInfo, its SHA-256 imprint
 * of this signature value, signed by a certificate made for time-stamping. The client runs it on every token before
 * embedding it (an http TSA's answer is only as good as its signature), and checkSignedPdf runs it on signed files.
 */
export function checkTimestampToken(token: asn1js.AsnType, signatureDigest: Uint8Array): TimestampCheck {
  const result: TimestampCheck = { problems: [], genTime: null, authority: null, certificate: null, certificates: [] };
  try {
    const info = new pkijs.ContentInfo({ schema: token });
    if (info.contentType !== OID.signedData) throw new Error('not a SignedData');
    const signed = new pkijs.SignedData({ schema: info.content });
    if (signed.encapContentInfo.eContentType !== OID.tstInfo) result.problems.push('the token holds no TSTInfo');
    const tstBytes = signed.encapContentInfo.eContent?.getValue();
    if (!tstBytes) throw new Error('no TSTInfo');
    const tst = pkijs.TSTInfo.fromBER(tstBytes);
    const authority = checkSigner(signed, new Uint8Array(tstBytes), { sha256Only: false });
    result.problems.push(...authority.problems);
    if (authority.certificate && !(new X509Certificate(authority.certificate).keyUsage ?? []).includes(EKU_TIME_STAMPING)) result.problems.push('the signer is not a time-stamp authority');
    if (tst.messageImprint.hashAlgorithm.algorithmId !== OID.sha256) result.problems.push('the imprint is not SHA-256');
    if (!same(bytesOf(tst.messageImprint.hashedMessage), signatureDigest)) result.problems.push('the time-stamp is for another signature');
    result.genTime = tst.genTime;
    result.authority = subjectOf(authority.certificate);
    result.certificate = authority.certificate;
    result.certificates = certificatesOf(signed);
  } catch (error) {
    result.problems.push(`the token can't be read (${error instanceof Error ? error.message : String(error)})`);
  }
  return result;
}


const pdfString = (text: string, key: string): string | null => {
  const m = new RegExp(`/${key}\\s*(<[0-9A-Fa-f]*>|\\/[^\\s/<>\\[\\]]+)`).exec(text);
  if (!m) return null;
  if (m[1]!.startsWith('/')) return m[1]!.slice(1);
  const bytes = Buffer.from(m[1]!.slice(1, -1), 'hex');
  return bytes[0] === 0xfe && bytes[1] === 0xff ? bytes.subarray(2).swap16().toString('utf16le') : bytes.toString('latin1');
};

const NOT_WHOLE = 'the signature does not cover the whole file';

/** The DER object at the start of a /Contents slot, and whether the rest of the slot is zero padding. */
function slotValue(contents: Uint8Array): { value: Uint8Array; padded: boolean } {
  const end = asn1js.fromBER(toArrayBuffer(contents)).offset;
  return { value: contents.subarray(0, end), padded: !contents.subarray(end).some((byte) => byte !== 0) };
}

function checkDocumentSignature(entry: SignatureEntry, covered: Buffer): void {
  const { value, padded } = slotValue(entry.contents);
  // The placeholder's padding isn't covered by the byte ranges (no PDF signature covers it); it must stay zeros.
  if (!padded) entry.problems.push('the signature value has bytes after the signature');
  const info = pkijs.ContentInfo.fromBER(toArrayBuffer(value));
  if (info.contentType !== OID.signedData) throw new Error('not a SignedData');
  const signed = new pkijs.SignedData({ schema: info.content });
  if (signed.encapContentInfo.eContentType !== OID.data || signed.encapContentInfo.eContent) entry.problems.push('the signature is not a detached signature over the file');
  const document = checkSigner(signed, new Uint8Array(covered), { sha256Only: true });
  entry.problems.push(...document.problems);
  entry.certificate = document.certificate;
  entry.certificates = certificatesOf(signed);
  const token = attribute(document.signerInfo.unsignedAttrs, OID.signatureTimeStampToken);
  if (!token) {
    entry.problems.push('no time-stamp');
    return;
  }
  const stamp = checkTimestampToken(token, sha256(document.signature));
  entry.problems.push(...stamp.problems.map((p) => (p === 'the time-stamp is for another signature' ? p : `time-stamp: ${p}`)));
  entry.timestamp = { genTime: stamp.genTime, certificate: stamp.certificate, certificates: stamp.certificates };
}

/** MUT-1865: a document time-stamp's /Contents is a TimeStampToken over the SHA-256 of its byte ranges. */
function checkDocumentTimestamp(entry: SignatureEntry, covered: Buffer): void {
  const { value, padded } = slotValue(entry.contents);
  if (!padded) entry.problems.push('the time-stamp value has bytes after the token');
  const stamp = checkTimestampToken(asn1js.fromBER(toArrayBuffer(value)).result, sha256(new Uint8Array(covered)));
  entry.problems.push(...stamp.problems.map((p) => (p === 'the time-stamp is for another signature' ? 'the document time-stamp is for other bytes' : `document time-stamp: ${p}`)));
  entry.certificate = stamp.certificate;
  entry.certificates = stamp.certificates;
  entry.timestamp = { genTime: stamp.genTime, certificate: stamp.certificate, certificates: stamp.certificates };
}

const isZeroRect = (value: unknown) => value instanceof PDFArray && value.asArray().every((n) => n.toString() === '0');

/** Whether `ref` (new in revision `at`) is an invisible signature field's widget: what a document time-stamp adds. */
function isSignatureWidget(reader: ObjectReader, ref: unknown, at: number): boolean {
  if (!(ref instanceof PDFRef)) return false;
  const widget = reader.dict(ref, at);
  return widget?.get(PDFName.of('Subtype'))?.toString() === '/Widget' && widget.get(PDFName.of('FT'))?.toString() === '/Sig' && isZeroRect(widget.get(PDFName.of('Rect')));
}

/** `after` keeps every entry of `before` in order and adds only signature widgets new in revision `at`. */
function onlyAddsWidgets(reader: ObjectReader, before: PDFArray | null, after: PDFArray | null, at: number): boolean {
  const old = before?.asArray() ?? [];
  const now = after?.asArray() ?? [];
  if (now.length < old.length || old.some((item, i) => item.toString() !== now[i]!.toString())) return false;
  return now.slice(old.length).every((item) => isSignatureWidget(reader, item, at));
}

function sameExcept(before: PDFDict, after: PDFDict, ignored: readonly string[]): boolean {
  const view = (d: PDFDict) =>
    d
      .entries()
      .filter(([key]) => !ignored.includes(key.toString()))
      .map(([key, value]) => `${key.toString()} ${value.toString()}`)
      .sort()
      .join('\n');
  return view(before) === view(after);
}

const arrayOf = (reader: ObjectReader, value: unknown, at: number): PDFArray | null => {
  const resolved = reader.resolve(value as never, at);
  return resolved instanceof PDFArray ? resolved : null;
};

/**
 * MUT-855, MUT-1865: what a later revision may change without touching what a signature covers: add objects, and
 * re-issue the catalog (its /DSS, /Extensions, and signature fields added to /AcroForm) and pages (signature widgets
 * added to /Annots). Anything else (a changed page, content or other object) is a change to the signed document.
 */
function changedObjects(reader: ObjectReader, revisions: readonly Revision[], index: number): string[] {
  const problems: string[] = [];
  const previous = revisions[index - 1]!;
  const catalogNumber = revisions.slice(0, index).reduce<number | null>((root, r) => r.root ?? root, null);
  for (const [number, offset] of revisions[index]!.objects) {
    if (number >= previous.size) continue;
    const before = reader.dict(PDFRef.of(number), index - 1);
    const after = reader.parseAt(offset);
    const allowed = (() => {
      if (!before || !(after instanceof PDFDict)) return false;
      if (number === catalogNumber) {
        const formBefore = reader.dict(before.get(PDFName.of('AcroForm')), index - 1);
        const formAfter = reader.dict(after.get(PDFName.of('AcroForm')), index);
        const formOk = !formBefore || (formAfter !== null && sameExcept(formBefore, formAfter, ['/Fields']) && onlyAddsWidgets(reader, arrayOf(reader, formBefore.get(PDFName.of('Fields')), index - 1), arrayOf(reader, formAfter.get(PDFName.of('Fields')), index), index));
        return formOk && sameExcept(before, after, ['/DSS', '/Extensions', '/AcroForm']);
      }
      if (before.get(PDFName.of('Type'))?.toString() === '/Page') {
        return sameExcept(before, after, ['/Annots']) && onlyAddsWidgets(reader, arrayOf(reader, before.get(PDFName.of('Annots')), index - 1), arrayOf(reader, after.get(PDFName.of('Annots')), index), index);
      }
      return false;
    })();
    if (!allowed) problems.push(`a later revision changes object ${number}`);
  }
  return problems;
}

/** Whether the bytes after `coveredTo` are only allowed revisions (problems if not). */
function checkAfter(pdf: Uint8Array, reader: ObjectReader, revisions: readonly Revision[], coveredTo: number): string[] {
  if (coveredTo === pdf.length) return [];
  const index = revisionEndingAt(revisions, coveredTo);
  const last = revisions.at(-1);
  if (index < 0 || !last || last.end !== pdf.length) return [NOT_WHOLE];
  const problems: string[] = [];
  // MUT-2486: what an update changes can't be judged against a revision this parser can't read.
  if (index + 1 < revisions.length && revisions.slice(0, index + 1).some((r) => r.opaque)) return [NOT_WHOLE];
  for (let i = index + 1; i < revisions.length; i += 1) {
    // MUT-2486: an update a reader would have to repair is one it may show differently.
    if (revisions[i]!.objects.size === 0 || !revisions[i]!.sound) return [NOT_WHOLE];
    problems.push(...changedObjects(reader, revisions, i));
  }
  return problems;
}

/** Every signature and document time-stamp in the file, in file order, each checked on its own. */
function signaturesOf(pdf: Uint8Array, text: string, reader: ObjectReader, revisions: readonly Revision[]): Array<SignatureEntry & { subFilter: string | null; reason: string | null }> {
  return [...text.matchAll(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g)].map((range) => {
    const [a, b, c, d] = range.slice(1, 5).map(Number) as [number, number, number, number];
    const dict = text.slice(text.lastIndexOf('<<', range.index), text.indexOf('>>', c) + 2);
    const subFilter = pdfString(dict, 'SubFilter');
    const entry: SignatureEntry & { subFilter: string | null; reason: string | null } = {
      kind: subFilter === 'ETSI.RFC3161' ? 'document-timestamp' : 'signature',
      problems: [],
      coveredTo: c + d,
      contents: new Uint8Array(),
      certificate: null,
      certificates: [],
      timestamp: null,
      subFilter,
      reason: pdfString(dict, 'Reason'),
    };
    if (a !== 0 || c + d > pdf.length) entry.problems.push(NOT_WHOLE);
    const slot = text.slice(b, c);
    if (!/^<[0-9A-Fa-f]+>$/.test(slot)) {
      entry.problems.push('the signature value is not where the byte ranges say');
      return entry;
    }
    entry.contents = new Uint8Array(Buffer.from(slot.slice(1, -1), 'hex'));
    entry.problems.push(...checkAfter(pdf, reader, revisions, c + d));
    try {
      const covered = Buffer.concat([Buffer.from(pdf.subarray(a, a + b)), Buffer.from(pdf.subarray(c, c + d))]);
      if (entry.kind === 'document-timestamp') checkDocumentTimestamp(entry, covered);
      else checkDocumentSignature(entry, covered);
    } catch (error) {
      entry.problems.push(`the signature can't be read (${error instanceof Error ? error.message : String(error)})`);
    }
    return entry;
  });
}

export function checkSignedPdf(pdf: Uint8Array): SignatureCheck {
  const result: SignatureCheck = { intact: false, problems: [], level: null, signatures: [], signer: null, timestampedAt: null, timestampAuthority: null, subFilter: null, reason: null };
  const text = Buffer.from(pdf).toString('latin1');
  const revisions = revisionsOf(pdf);
  const reader = new ObjectReader(pdf, revisions);
  const all = signaturesOf(pdf, text, reader, revisions);
  const document = all.find((s) => s.kind === 'signature');
  if (!document) return { ...result, problems: ['not signed'] };
  result.signatures = all.map((s) => ({ kind: s.kind, problems: s.problems, coveredTo: s.coveredTo, contents: s.contents, certificate: s.certificate, certificates: s.certificates, timestamp: s.timestamp }));
  result.subFilter = document.subFilter;
  result.reason = document.reason;
  result.signer = subjectOf(document.certificate);
  result.timestampedAt = document.timestamp?.genTime ?? null;
  result.timestampAuthority = subjectOf(document.timestamp?.certificate ?? null);
  // The document signature's problems as they always were; a document time-stamp's are named as its own.
  result.problems.push(...document.problems);
  for (const stamp of all.filter((s) => s.kind === 'document-timestamp')) result.problems.push(...stamp.problems.filter((p) => !result.problems.includes(p)));
  result.intact = result.problems.length === 0;
  const hasDss = Boolean(reader.dict(reader.catalog()?.get(PDFName.of('DSS'))));
  result.level = !document.timestamp ? null : hasDss && all.some((s) => s.kind === 'document-timestamp') ? 'B-LTA' : hasDss ? 'B-LT' : 'B-T';
  return result;
}

export interface LongTermCheck {
  ok: boolean;
  level: SignatureLevel | null;
  problems: string[];
}

const isAnchor = (cert: Uint8Array, anchors: readonly Uint8Array[]) => anchors.some((a) => same(a, cert));

function issuedBy(issuer: Uint8Array, cert: Uint8Array): boolean {
  try {
    const child = new X509Certificate(cert);
    const parent = new X509Certificate(issuer);
    return child.checkIssued(parent) && child.verify(parent.publicKey);
  } catch {
    return false;
  }
}

const describe = (cert: Uint8Array) => new X509Certificate(cert).subject.replace(/\n/g, ', ');

/**
 * Whether `leaf`'s chain was good at `signedAt`, from the file alone (no network): it builds from the DSS's and the
 * CMS's certificates to a trust anchor, every certificate was valid then, and every non-anchor certificate has a
 * verified OCSP response or CRL in the DSS that vouches for it then.
 */
function checkChainAt(leaf: Uint8Array, signedAt: Date, pool: readonly Uint8Array[], dss: { ocspResponses: Uint8Array[]; crls: Uint8Array[] }, options: { at: Date; trustAnchors: readonly Uint8Array[] }): string[] {
  const problems: string[] = [];
  let current = leaf;
  for (let depth = 0; depth < 8; depth += 1) {
    if (isAnchor(current, options.trustAnchors)) return problems;
    const x509 = new X509Certificate(current);
    if (signedAt < new Date(x509.validFrom) || signedAt > new Date(x509.validTo)) problems.push(`${describe(current)} was not valid at ${signedAt.toISOString()}`);
    const issuer = [...pool, ...options.trustAnchors].find((c) => !same(c, current) && issuedBy(c, current));
    if (!issuer) return [...problems, `no chain from ${describe(current)} to a trust anchor`];
    const vouched = [
      ...dss.ocspResponses.map((r) => () => verifyOcspResponse(r, current, issuer, { signedAt, now: options.at })),
      ...dss.crls.map((r) => () => verifyCrl(r, current, issuer, { signedAt, now: options.at })),
    ].some((check) => {
      try {
        check();
        return true;
      } catch (error) {
        if (error instanceof RevocationError && error.revoked) problems.push(error.message);
        return false;
      }
    });
    if (!vouched) problems.push(`the DSS holds no revocation data that vouches for ${describe(current)}`);
    current = issuer;
  }
  return [...problems, 'the chain is too long'];
}

/**
 * MUT-855 (design D9): long-term validation from the file alone, as a validator would run it at `at` (a date after the
 * signer's certificate ended): every signature is intact; the signer's and each time-stamp authority's chains were
 * good when time-stamped, as the DSS proves; and the last time-stamp's authority is still valid at `at` (its time
 * proves everything before it existed then). Trust anchors are the caller's (the development root in tests).
 */
export function checkLongTermValidation(pdf: Uint8Array, options: { at: Date; trustAnchors: readonly Uint8Array[] }): LongTermCheck {
  const check = checkSignedPdf(pdf);
  const problems = [...check.problems];
  const dss = new ObjectReader(pdf, revisionsOf(pdf)).dss();
  if (!dss) return { ok: false, level: check.level, problems: [...problems, 'no DSS'] };
  const pool = [...dss.certificates, ...check.signatures.flatMap((s) => [...s.certificates, ...(s.timestamp?.certificates ?? [])])];
  for (const signature of check.signatures) {
    const stamp = signature.timestamp;
    if (!stamp?.genTime || !stamp.certificate) continue;
    if (signature.kind === 'signature' && signature.certificate) problems.push(...checkChainAt(signature.certificate, stamp.genTime, pool, dss, options));
    problems.push(...checkChainAt(stamp.certificate, stamp.genTime, pool, dss, options).map((p) => `time-stamp: ${p}`));
  }
  const last = check.signatures.filter((s) => s.timestamp?.certificate).at(-1)?.timestamp?.certificate;
  if (!last) problems.push('no time-stamp');
  else {
    const tsa = new X509Certificate(last);
    if (options.at < new Date(tsa.validFrom) || options.at > new Date(tsa.validTo)) problems.push(`the last time-stamp's authority is not valid at ${options.at.toISOString()}: the file needs a newer archive time-stamp`);
  }
  return { ok: problems.length === 0, level: check.level, problems: [...new Set(problems)] };
}
