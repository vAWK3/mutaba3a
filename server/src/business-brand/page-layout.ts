import { z } from '@hono/zod-openapi';

/**
 * MUT-2298 (epic MUT-2105, ADR-700 d3, d4): the rules for a page layout written in MTB3A. Pure: the PUT schema, the
 * operator import and (MUT-2106) the PDF engine read them.
 */

/** ADR-700 d4 (MUT-2107: a minimum per side, so a running header or footer band is never cut): each number's range and step; a written value is rounded to its step. Margins in cm, the base size in pt. */
export const PAGE_LAYOUT_BOUNDS = {
  marginTop: { min: 0.9, max: 5, step: 0.1 },
  marginBottom: { min: 1.8, max: 5, step: 0.1 },
  marginLeft: { min: 0.5, max: 5, step: 0.1 },
  marginRight: { min: 0.5, max: 5, step: 0.1 },
  baseFontSize: { min: 8, max: 16, step: 0.5 },
  lineHeight: { min: 1, max: 2, step: 0.1 },
} as const;

type Bound = (typeof PAGE_LAYOUT_BOUNDS)[keyof typeof PAGE_LAYOUT_BOUNDS];

/** `value` to the nearest multiple of `step`, without float noise (0.30000000000000004 → 0.3). */
export function roundToStep(value: number, step: number): number {
  const decimals = (String(step).split('.')[1] ?? '').length;
  return Number((Math.round(value / step) * step).toFixed(decimals));
}

/** ADR-700 d3: the font families MTB3A draws in Arabic, Hebrew and English; the ids MTB3A writes. */
export const FONT_FAMILIES = ['Sans', 'Serif', 'Plex'] as const;
export type FontFamily = (typeof FONT_FAMILIES)[number];

/** Malafat's and older font names to the nearest family (lower case). Anything not here and no family id reads Sans. */
export const FONT_ALIASES: Readonly<Record<string, FontFamily>> = Object.freeze({
  'noto sans': 'Sans',
  'noto sans hebrew': 'Sans',
  'noto sans arabic': 'Sans',
  assistant: 'Sans',
  'noto serif': 'Serif',
  'noto serif hebrew': 'Serif',
  'frank ruhl libre': 'Serif',
  frankruhl: 'Serif',
  david: 'Serif',
  'ibm plex sans': 'Plex',
  'ibm plex sans hebrew': 'Plex',
  'ibm plex sans arabic': 'Plex',
});

/** The family a stored font name prints in: a family id as is, a known name through the aliases, else Sans. */
export function familyOf(name: string | null | undefined): FontFamily {
  const trimmed = (name ?? '').trim();
  const id = FONT_FAMILIES.find((f) => f === trimmed);
  return id ?? FONT_ALIASES[trimmed.toLowerCase()] ?? 'Sans';
}

const bounded = (bound: Bound, unit: string) =>
  z
    .number()
    .min(bound.min)
    .max(bound.max)
    .transform((v) => roundToStep(v, bound.step))
    .openapi({ description: `${unit}, ${bound.min}–${bound.max}, rounded to ${bound.step}` });

/** What PUT /v1/business-brand takes as `pageLayout`: every key, bounded, fonts as family ids. */
export const BrandPageLayoutInputSchema = z
  .object({
    pageSize: z.enum(['A4', 'LETTER']),
    marginTop: bounded(PAGE_LAYOUT_BOUNDS.marginTop, 'cm'),
    marginBottom: bounded(PAGE_LAYOUT_BOUNDS.marginBottom, 'cm'),
    marginLeft: bounded(PAGE_LAYOUT_BOUNDS.marginLeft, 'cm'),
    marginRight: bounded(PAGE_LAYOUT_BOUNDS.marginRight, 'cm'),
    bodyFont: z.enum(FONT_FAMILIES),
    headingFont: z.enum(FONT_FAMILIES),
    baseFontSize: bounded(PAGE_LAYOUT_BOUNDS.baseFontSize, 'pt'),
    lineHeight: bounded(PAGE_LAYOUT_BOUNDS.lineHeight, 'line height'),
    headingScale: z.enum(['COMPACT', 'STANDARD', 'FORMAL']),
  })
  .strict()
  .openapi('BrandPageLayoutInput', {
    description:
      'MUT-2298 (ADR-700): the whole layout. Margins are physical (left is the paper’s left in every language). Fonts are MTB3A’s family ids: Sans, Serif, Plex. Since 1.496.0-mut2105.',
  });

export type BrandPageLayoutInput = z.infer<typeof BrandPageLayoutInputSchema>;
