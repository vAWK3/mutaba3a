import { createHash } from 'node:crypto';
import type { z } from '@hono/zod-openapi';
import { ApiError } from '../errors.js';
import type { BrandLocale, BrandPackImage, BrandPackRecord } from '../repositories/ports.js';
import { ISSUER_LOGO_MAX_BYTES, logoTypeOf } from '../routes/issuing.js';
import type { BrandPackRequestSchema } from '../schemas.js';
import { BRAND_LOCALES, FOOTER_MAX, LETTERHEAD_STYLES } from './malafat-brand.js';

type BrandPackRequest = z.infer<typeof BrandPackRequestSchema>;

/** MUT-1740: an image of the push, checked like an uploaded logo (PNG/JPEG by its own bytes, at most 256 KB) and its hash. */
function imageOf(field: string, image: { png: string; sha256: string } | null | undefined): BrandPackImage {
  if (!image) return null;
  const bytes = new Uint8Array(Buffer.from(image.png, 'base64'));
  if (bytes.length > ISSUER_LOGO_MAX_BYTES) throw new ApiError('VALIDATION_FAILED', `An image is at most ${ISSUER_LOGO_MAX_BYTES / 1024} KB`, { field, reason: 'IMAGE_TOO_LARGE' });
  const contentType = logoTypeOf(bytes);
  if (!contentType) throw new ApiError('VALIDATION_FAILED', 'An image is a PNG or a JPEG file', { field, reason: 'NOT_AN_IMAGE' });
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== image.sha256) throw new ApiError('VALIDATION_FAILED', 'The image does not match its sha256', { field: `${field}.sha256`, reason: 'SHA256_MISMATCH' });
  return { contentType, bytes, sha256 };
}

const blank = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);

/** The pack and images MTB3A keeps from one push (ADR-513 d5; the field map in `.claude/designs/mut-713/malafat-brand-pack.md`). */
export function brandPackFrom(organizationId: string, body: BrandPackRequest): { pack: Omit<BrandPackRecord, 'updatedAt'>; images: { logo: BrandPackImage; signature: BrandPackImage; stamp: BrandPackImage } } {
  const footer = blank(body.disclaimer);
  const locales = BRAND_LOCALES.flatMap((locale: BrandLocale) => {
    const l = body.locales?.[locale];
    return l && (blank(l.firmName) || blank(l.address)) ? [{ locale, firmName: blank(l.firmName), address: blank(l.address) }] : [];
  });
  return {
    pack: {
      organizationId,
      version: new Date(body.version),
      firmName: body.firmName.trim(),
      address: blank(body.address),
      phone: blank(body.phone),
      email: blank(body.email),
      website: blank(body.website),
      footerNote: footer && footer.length <= FOOTER_MAX ? footer : null,
      footerTooLong: !!footer && footer.length > FOOTER_MAX,
      documentStyle: body.letterheadStyle ? (LETTERHEAD_STYLES[body.letterheadStyle] ?? null) : null,
      signatoryName: body.signature ? blank(body.signature.signatoryName) : null,
      links: { brand: body.links.brand, invoicing: body.links.invoicing },
      locales,
    },
    images: { logo: imageOf('logo', body.logo), signature: imageOf('signature', body.signature), stamp: imageOf('stamp', body.stamp) },
  };
}
