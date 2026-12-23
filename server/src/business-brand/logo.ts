import { createHash } from 'node:crypto';
import { ApiError } from '../errors.js';
import type { IssuerLogoRecord, LedgerStore } from '../repositories/ports.js';

/** MUT-646: a logo is a PNG or a JPEG of at most this size, told apart by its first bytes (never the header's word). */
export const ISSUER_LOGO_MAX_BYTES = 256 * 1024;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
export const logoTypeOf = (bytes: Uint8Array): 'image/png' | 'image/jpeg' | null => {
  const at = (i: number) => bytes[i] ?? -1;
  // A PNG: its signature, then an IHDR chunk with a width and height, and an IEND at the end.
  if (PNG_SIGNATURE.every((b, i) => at(i) === b)) {
    const ihdr = String.fromCharCode(at(12), at(13), at(14), at(15)) === 'IHDR';
    const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const sized = bytes.length > 24 && size.getUint32(16) > 0 && size.getUint32(20) > 0;
    const end = String.fromCharCode(at(bytes.length - 8), at(bytes.length - 7), at(bytes.length - 6), at(bytes.length - 5)) === 'IEND';
    return ihdr && sized && end ? 'image/png' : null;
  }
  // A JPEG: its start marker, a frame header (SOF0-2) and its end marker.
  if (at(0) === 0xff && at(1) === 0xd8 && at(bytes.length - 2) === 0xff && at(bytes.length - 1) === 0xd9) {
    for (let i = 2; i < bytes.length - 1; i++) if (at(i) === 0xff && at(i + 1) >= 0xc0 && at(i + 1) <= 0xc2) return 'image/jpeg';
  }
  return null;
};

export const logoTooLarge = () => new ApiError('PAYLOAD_TOO_LARGE', `A logo is at most ${ISSUER_LOGO_MAX_BYTES / 1024} KB`);

/**
 * MUT-646 / MUT-2304: the one logo upload, whoever sends it (the person's PUT /v1/issuer/logo, a partner app's
 * PUT …/business-identity/images/logo). Size, sniffing and whether the PDF engine can draw it are checked here, then the
 * logo is kept unchanged and every connected app is told. The caller audits it. Never logs the bytes.
 */
export async function saveBusinessLogo(
  store: Pick<LedgerStore, 'issuing' | 'businessBrand'>,
  input: { organizationId: string; bytes: Uint8Array; at: Date; logoPrints?: ((bytes: Uint8Array) => Promise<boolean>) | null },
): Promise<IssuerLogoRecord> {
  const { organizationId, bytes, at } = input;
  if (bytes.length > ISSUER_LOGO_MAX_BYTES) throw logoTooLarge();
  const contentType = logoTypeOf(bytes);
  if (!contentType || (input.logoPrints && !(await input.logoPrints(bytes)))) throw new ApiError('VALIDATION_FAILED', 'A logo is a PNG or a JPEG file', { field: 'body', reason: 'LOGO_NOT_AN_IMAGE' });
  const logo = await store.issuing.addLogo(organizationId, { contentType, bytes, sha256: createHash('sha256').update(bytes).digest('hex') }, at);
  await store.businessBrand.changed(organizationId, at);
  return logo;
}
