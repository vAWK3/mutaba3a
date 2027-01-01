import { createHash } from 'node:crypto';
import { ApiError } from '../errors.js';
import type { SignImageKind } from '../issuing/types.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ISSUER_LOGO_MAX_BYTES, logoTypeOf } from './logo.js';

type Store = Pick<LedgerStore, 'issuing' | 'businessBrand'>;

export const signImageTooLarge = (kind: SignImageKind) => new ApiError('PAYLOAD_TOO_LARGE', `A ${kind} image is at most ${ISSUER_LOGO_MAX_BYTES / 1024} KB`);

/**
 * MUT-1633 / MUT-2790: the one signature and stamp upload, from MTB3A's own screens or the Barmajiyat business page: the
 * logo's cap and checks. Each upload is its own record, so an issued document keeps the one it was issued with. The caller
 * audits it. Never logs the bytes.
 */
export async function saveSignImage(store: Store, input: { organizationId: string; kind: SignImageKind; bytes: Uint8Array; at: Date; prints: ((bytes: Uint8Array) => Promise<boolean>) | null }): Promise<{ id: string }> {
  const { organizationId, kind, bytes, at, prints } = input;
  if (bytes.length > ISSUER_LOGO_MAX_BYTES) throw signImageTooLarge(kind);
  const contentType = logoTypeOf(bytes);
  if (!contentType || (prints && !(await prints(bytes)))) throw new ApiError('VALIDATION_FAILED', `A ${kind} image is a PNG or a JPEG file`, { field: 'body', reason: 'NOT_AN_IMAGE' });
  const image = await store.issuing.addSignImage(organizationId, kind, { contentType, bytes, sha256: createHash('sha256').update(bytes).digest('hex') }, at);
  await store.businessBrand.changed(organizationId, at);
  return image;
}

/** New documents print without it; issued ones keep theirs. */
export async function removeSignImage(store: Store, input: { organizationId: string; kind: SignImageKind; at: Date }): Promise<void> {
  await store.issuing.clearSignImage(input.organizationId, input.kind, input.at);
  await store.businessBrand.changed(input.organizationId, input.at);
}
