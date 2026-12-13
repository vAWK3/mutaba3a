import { X509Certificate } from 'node:crypto';
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString } from 'pdf-lib';
import { buildSignedData, OID, sha256, type SigningKey } from '../../issuing/pdf/sign/cms.js';
import { appendRevision, catalogOf } from '../../issuing/pdf/sign/incremental.js';
import type { DocumentSigner } from '../../issuing/pdf/sign/index.js';
import type { Timestamper } from '../../issuing/pdf/sign/timestamp.js';
import { checkSignedPdf } from '../../issuing/pdf/sign/verify.js';
import { EMPLOYER_SIGNATURE_FIELD } from './pdf.js';

/**
 * MUT-1903 (rule ב.2.ח, ADR-546 d6): the employer's approved electronic signature on the locked form, behind one port
 * with two adapters. Only one is live per deployment (FORM_101_SIGNER):
 *
 *   U `upload` (the default): the employer signs the to-sign PDF with their own approved certificate (a smart card, in
 *     Adobe, Foxit or ComsignTrust) and uploads it. Accepted only when the file is an incremental update of the exact
 *     to-sign bytes, its signature is intact and covers them, and the signer's chain ends in a configured Israeli
 *     licensed CA (FORM_101_TRUST_ANCHORS), valid when it signed.
 *   A `inApp` (off until the Tax Authority confirms, FORM_101_SIGNER_A): MTB3A's issuing certificate signs on the
 *     employer's behalf after the employer's explicit approve, audited.
 */
export type Form101SignerKind = 'upload' | 'inApp';

export type Form101SignatureRefusal = 'F101_WRONG_FILE' | 'F101_NO_SIGNATURE' | 'F101_MODIFIED' | 'F101_UNTRUSTED_CERT' | 'F101_CERT_EXPIRED';

export type Form101SignatureCheck = { ok: true; signedAt: Date; signer: string | null; timestamped: boolean } | { ok: false; reason: Form101SignatureRefusal; problems: string[] };

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

function issuedBy(issuer: Uint8Array, cert: Uint8Array): boolean {
  try {
    const child = new X509Certificate(cert);
    const parent = new X509Certificate(issuer);
    return child.checkIssued(parent) && child.verify(parent.publicKey);
  } catch {
    return false;
  }
}

/** Builds the signer's chain to an anchor and checks each link was valid at `at`. */
function chainCheck(leaf: Uint8Array, pool: readonly Uint8Array[], anchors: readonly Uint8Array[], at: Date): { reason: 'F101_UNTRUSTED_CERT' | 'F101_CERT_EXPIRED'; problem: string } | null {
  let current = leaf;
  for (let depth = 0; depth < 8; depth += 1) {
    const x509 = new X509Certificate(current);
    if (at < new Date(x509.validFrom) || at > new Date(x509.validTo)) return { reason: 'F101_CERT_EXPIRED', problem: `${x509.subject.replace(/\n/g, ', ')} was not valid at ${at.toISOString()}` };
    if (anchors.some((a) => same(a, current))) return null;
    const issuer = [...pool, ...anchors].find((c) => !same(c, current) && issuedBy(c, current));
    if (!issuer) return { reason: 'F101_UNTRUSTED_CERT', problem: 'no chain to a licensed certification authority' };
    current = issuer;
  }
  return { reason: 'F101_UNTRUSTED_CERT', problem: 'the chain is too long' };
}

/**
 * U: whether `uploaded` is the to-sign file signed by the employer. The signing date is the signature's time-stamp when
 * it has one, else `now` (the moment the server verified it); the certificate must be valid then.
 */
export function verifyEmployerSigned(toSign: Uint8Array, uploaded: Uint8Array, trustAnchors: readonly Uint8Array[], now: Date): Form101SignatureCheck {
  if (uploaded.length <= toSign.length || !same(uploaded.subarray(0, toSign.length), toSign)) return { ok: false, reason: 'F101_WRONG_FILE', problems: ['not an incremental update of the locked form'] };
  let check: ReturnType<typeof checkSignedPdf>;
  try {
    check = checkSignedPdf(uploaded);
  } catch (error) {
    return { ok: false, reason: 'F101_NO_SIGNATURE', problems: [error instanceof Error ? error.message : String(error)] };
  }
  const signature = check.signatures.find((s) => s.kind === 'signature');
  if (!signature) return { ok: false, reason: 'F101_NO_SIGNATURE', problems: check.problems };
  // A smart-card signature need not carry a time-stamp (then the date is the server's verification): only that is forgiven.
  const problems = check.problems.filter((p) => p !== 'no time-stamp');
  if (problems.length > 0 || signature.coveredTo < toSign.length) return { ok: false, reason: 'F101_MODIFIED', problems: problems.length > 0 ? problems : ['the signature does not cover the locked form'] };
  if (!signature.certificate) return { ok: false, reason: 'F101_NO_SIGNATURE', problems: ['no signer certificate'] };
  const signedAt = check.timestampedAt ?? now;
  const chain = chainCheck(signature.certificate, signature.certificates, trustAnchors, signedAt);
  if (chain) return { ok: false, reason: chain.reason, problems: [chain.problem] };
  return { ok: true, signedAt, signer: check.signer, timestamped: check.timestampedAt !== null };
}

/** Room for a CAdES signature with its chain and a time-stamp token. */
const SIGNATURE_BYTES = 32 * 1024;
const BYTE_RANGE_PLACEHOLDER = /\/ByteRange\s*\[\s*0\s+\/\*{10}\s+\/\*{10}\s+\/\*{10}\s*\]/g;

/**
 * Signs the to-sign file's employer field in its own incremental update (the bytes before are untouched): the same
 * shape a desktop signing tool produces. A's adapter signs with it; tests build U's uploads with it.
 */
export async function signEmployerField(toSign: Uint8Array, details: { reason: string; name: string; signedAt: Date }, key: SigningKey, timestamper: Timestamper | null): Promise<Uint8Array> {
  const prepared = await appendRevision(toSign, ({ doc, add, update }) => {
    const context = doc.context;
    const page = doc.getPage(doc.getPageCount() - 1);
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray)?.asArray() ?? [];
    const widgetRef = annots.find((ref): ref is PDFRef => ref instanceof PDFRef && (context.lookup(ref, PDFDict).get(PDFName.of('T')) as PDFString | PDFHexString | undefined)?.decodeText() === EMPLOYER_SIGNATURE_FIELD);
    if (!widgetRef) throw new Error('The to-sign file has no employer signature field');
    const byteRange = PDFArray.withContext(context);
    byteRange.push(PDFNumber.of(0));
    for (let i = 0; i < 3; i += 1) byteRange.push(PDFName.of('**********'));
    const signature = add(
      context.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', SubFilter: 'ETSI.CAdES.detached', ByteRange: byteRange, Contents: PDFHexString.of('0'.repeat(SIGNATURE_BYTES * 2)), Reason: PDFHexString.fromText(details.reason), Name: PDFHexString.fromText(details.name), M: PDFString.fromDate(details.signedAt) }),
    );
    const widget = context.lookup(widgetRef, PDFDict).clone(context);
    widget.set(PDFName.of('V'), signature);
    update(widgetRef, widget);
    const { ref, dict: catalog } = catalogOf(doc);
    const form = (catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict) ?? context.obj({ Fields: [widgetRef] })).clone(context);
    form.set(PDFName.of('SigFlags'), PDFNumber.of(3));
    catalog.set(PDFName.of('AcroForm'), form);
    update(ref, catalog);
  });
  const text = Buffer.from(prepared).toString('latin1');
  const ranges = [...text.slice(toSign.length).matchAll(BYTE_RANGE_PLACEHOLDER)];
  if (ranges.length !== 1) throw new Error('Expected one /ByteRange placeholder');
  const rangeAt = toSign.length + ranges[0]!.index;
  const placeholder = `<${'0'.repeat(SIGNATURE_BYTES * 2)}>`;
  const contentsStart = text.indexOf(placeholder, toSign.length);
  const contentsEnd = contentsStart + placeholder.length;
  const filled = `/ByteRange [0 ${contentsStart} ${contentsEnd} ${prepared.length - contentsEnd}]`;
  const out = Buffer.from(prepared);
  out.write(filled.padEnd(ranges[0]![0].length, ' '), rangeAt, 'latin1');
  const covered = Buffer.concat([out.subarray(0, contentsStart), out.subarray(contentsEnd)]);
  const cms = await buildSignedData({ key, contentType: OID.data, contentDigest: sha256(new Uint8Array(covered)), ...(timestamper ? { timestamp: (digest: Uint8Array) => timestamper.timestamp(digest) } : {}), at: details.signedAt });
  if (cms.length > SIGNATURE_BYTES) throw new Error('The signature does not fit its placeholder');
  out.write(Buffer.from(cms).toString('hex').toUpperCase().padEnd(SIGNATURE_BYTES * 2, '0'), contentsStart + 1, 'latin1');
  return new Uint8Array(out);
}

/** A: MTB3A's issuing signer on the employer's behalf; the reason names the employer. Throws when the TSA or key fails. */
export function inAppReason(employerName: string): string {
  return `נחתם ע"י MTB3A בשם ${employerName}`;
}

export async function signInApp(signer: DocumentSigner, pdf: Uint8Array, employerName: string, signedAt: Date): Promise<Uint8Array> {
  return signer.sign(pdf, { reason: inAppReason(employerName), name: employerName, signedAt });
}

/** PEM bundle (FORM_101_TRUST_ANCHORS) → DER certificates. */
export function trustAnchorsFrom(pem: string | undefined): Uint8Array[] {
  if (!pem) return [];
  return [...pem.matchAll(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/g)].map((m) => new Uint8Array(Buffer.from(m[1]!.replace(/\s+/g, ''), 'base64')));
}
