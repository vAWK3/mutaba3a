import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { der, parseCertificate, toArrayBuffer, type SigningKey } from './cms.js';

/**
 * MUT-855 (design D7): an OCSP responder and a CRL issuer in this process, for the development authority and the
 * tests, so the whole B-LT path (fetch, verify, embed, validate) runs offline. Signs with SHA-256 and RSA, like the
 * development keys. Never used in production: production asks the URLs in its certificates.
 */

const OCSP_BASIC = '1.3.6.1.5.5.7.48.1.1';
const SHA256_WITH_RSA = new pkijs.AlgorithmIdentifier({ algorithmId: '1.2.840.113549.1.1.11', algorithmParams: new asn1js.Null() });

export type OcspStatus = 'good' | 'revoked' | 'unknown';

export interface OcspAnswer {
  /** Signs the response: the issuer's own key, or a delegated responder's (its chain's first certificate is sent along). */
  responder: SigningKey;
  /** Per certificate serial (hex, as X509Certificate.serialNumber prints it); good by default. */
  status?: (serialHex: string) => OcspStatus;
  thisUpdate?: Date;
  /** null = no nextUpdate. Default: a day after thisUpdate. */
  nextUpdate?: Date | null;
  /** Whether the responder's certificate rides in the response (a delegated responder must send it). */
  includeResponderCertificate?: boolean;
}

const DAY_MS = 86_400_000;
const serialHexOf = (serial: asn1js.Integer) => Buffer.from(serial.valueBlock.valueHexView).toString('hex').toUpperCase().replace(/^(00)+(?=.)/, '');

function statusBlock(status: OcspStatus, revokedAt: Date): asn1js.BaseBlock {
  if (status === 'good') return new asn1js.Primitive({ idBlock: { tagClass: 3, tagNumber: 0 } });
  if (status === 'unknown') return new asn1js.Primitive({ idBlock: { tagClass: 3, tagNumber: 2 } });
  return new asn1js.Constructed({ idBlock: { tagClass: 3, tagNumber: 1 }, value: [new asn1js.GeneralizedTime({ valueDate: revokedAt })] });
}

/** The OCSPResponse (DER) to an OCSP request (DER), one SingleResponse per certificate asked about. */
export async function answerOcspRequest(request: Uint8Array, answer: OcspAnswer): Promise<Uint8Array> {
  const asked = pkijs.OCSPRequest.fromBER(toArrayBuffer(request));
  const thisUpdate = answer.thisUpdate ?? new Date();
  const nextUpdate = answer.nextUpdate === undefined ? new Date(thisUpdate.getTime() + DAY_MS) : answer.nextUpdate;
  const responderCert = parseCertificate(answer.responder.chain[0]!);
  const data = new pkijs.ResponseData({
    responderID: responderCert.subject,
    producedAt: thisUpdate,
    responses: asked.tbsRequest.requestList.map(
      (r) =>
        new pkijs.SingleResponse({
          certID: r.reqCert,
          certStatus: statusBlock(answer.status?.(serialHexOf(r.reqCert.serialNumber)) ?? 'good', thisUpdate),
          thisUpdate,
          ...(nextUpdate ? { nextUpdate } : {}),
        }),
    ),
  });
  data.tbsView = der(data.toSchema(true));
  const basic = new pkijs.BasicOCSPResponse({
    tbsResponseData: data,
    signatureAlgorithm: SHA256_WITH_RSA,
    signature: new asn1js.BitString({ valueHex: toArrayBuffer(await answer.responder.sign(data.tbsView)) }),
    ...(answer.includeResponderCertificate ? { certs: [responderCert] } : {}),
  });
  return der(
    new pkijs.OCSPResponse({
      responseStatus: new asn1js.Enumerated({ value: 0 }),
      responseBytes: new pkijs.ResponseBytes({ responseType: OCSP_BASIC, response: new asn1js.OctetString({ valueHex: toArrayBuffer(der(basic.toSchema())) }) }),
    }).toSchema(),
  );
}

/** A CRL (DER) signed by `issuer` (its chain's first certificate is the CRL issuer), listing `revokedSerials`. */
export async function issueCrl(issuer: SigningKey, options: { revoked?: readonly asn1js.Integer[]; thisUpdate?: Date; nextUpdate?: Date } = {}): Promise<Uint8Array> {
  const issuerCert = parseCertificate(issuer.chain[0]!);
  const thisUpdate = options.thisUpdate ?? new Date();
  const crl = new pkijs.CertificateRevocationList({
    version: 1,
    signature: SHA256_WITH_RSA,
    issuer: issuerCert.subject,
    thisUpdate: new pkijs.Time({ type: 1, value: thisUpdate }),
    nextUpdate: new pkijs.Time({ type: 1, value: options.nextUpdate ?? new Date(thisUpdate.getTime() + DAY_MS) }),
    ...(options.revoked?.length ? { revokedCertificates: options.revoked.map((serial) => new pkijs.RevokedCertificate({ userCertificate: serial, revocationDate: new pkijs.Time({ type: 1, value: thisUpdate }) })) } : {}),
  });
  crl.tbsView = der((crl as unknown as { encodeTBS(): asn1js.Sequence }).encodeTBS());
  crl.signatureAlgorithm = SHA256_WITH_RSA;
  crl.signatureValue = new asn1js.BitString({ valueHex: toArrayBuffer(await issuer.sign(crl.tbsView)) });
  return der(crl.toSchema());
}
