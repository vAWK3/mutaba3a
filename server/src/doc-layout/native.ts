import { PAGE_LAYOUT_BOUNDS, roundToStep, type FontFamily } from '../business-brand/page-layout.js';
import type { BrandPageLayout } from '../repositories/ports.js';

/**
 * MUT-2298 (epic MUT-2105, ADR-700 d1, d2): what each document style of look V2 prints while a profile's layout was never
 * customised, as data. Pure, no imports from routes, stores or the renderer: `GET /v1/business-brand` shows it as
 * `effectivePageLayout`, and the layout core (MUT-2106) takes it as each style's native layout, so `layout = null`
 * prints exactly today's PDF. Keep it equal to `issuing/pdf/styles.ts` and `lookFrame` until MUT-2106 reads it there.
 */

/** Points per centimetre (72 pt to the inch, 2.54 cm to the inch). */
export const PT_PER_CM = 72 / 2.54;

export const cmToPt = (cm: number): number => cm * PT_PER_CM;
export const ptToCm = (pt: number): number => pt / PT_PER_CM;

/** One style's own layout: pdfmake's physical margins `[left, top, right, bottom]` in pt, the base text and its families. */
export interface NativeLayout {
  margins: readonly [number, number, number, number];
  base: number;
  lineHeight: number;
  bodyFamily: FontFamily;
  headingFamily: FontFamily;
}

const BASE = 9.5;
const LINE_HEIGHT = 1.3;

/**
 * styles.ts: Professional and Modern keep 40 pt sides, 34 pt top, 50 pt bottom; Minimal 56 / 44 / 56. Professional heads
 * in Frank Ruhl (Serif) over IBM Plex text; Modern is IBM Plex throughout; Minimal is Assistant (Sans). Arabic is
 * Thmanyah in every one (ADR-261 d3).
 */
export const NATIVE_LAYOUTS = {
  PROFESSIONAL: { margins: [40, 34, 40, 50], base: BASE, lineHeight: LINE_HEIGHT, bodyFamily: 'Plex', headingFamily: 'Serif' },
  MODERN: { margins: [40, 34, 40, 50], base: BASE, lineHeight: LINE_HEIGHT, bodyFamily: 'Plex', headingFamily: 'Plex' },
  MINIMAL: { margins: [56, 44, 56, 56], base: BASE, lineHeight: LINE_HEIGHT, bodyFamily: 'Sans', headingFamily: 'Sans' },
} as const satisfies Record<string, NativeLayout>;

export type NativeStyle = keyof typeof NATIVE_LAYOUTS;

/** A stored style name's native layout; an unknown or missing one is Professional's (the issuer details' default). */
export function nativeLayoutOf(style: string | null | undefined): NativeLayout {
  return NATIVE_LAYOUTS[(style ?? '') as NativeStyle] ?? NATIVE_LAYOUTS.PROFESSIONAL;
}

const cm = (pt: number) => roundToStep(ptToCm(pt), PAGE_LAYOUT_BOUNDS.margin.step);

/**
 * The style's native layout as a page layout record (A4, margins in cm rounded to the editor's step, STANDARD headings),
 * so an editor's default state shows the numbers that print.
 */
export function nativePageLayout(style: string | null | undefined): BrandPageLayout {
  const n = nativeLayoutOf(style);
  const [left, top, right, bottom] = n.margins;
  return { pageSize: 'A4', marginTop: cm(top), marginBottom: cm(bottom), marginLeft: cm(left), marginRight: cm(right), bodyFont: n.bodyFamily, headingFont: n.headingFamily, baseFontSize: n.base, lineHeight: n.lineHeight, headingScale: 'STANDARD' };
}
