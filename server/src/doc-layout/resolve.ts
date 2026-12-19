import { familyOf, type FontFamily } from '../business-brand/page-layout.js';
import type { BrandHeadingScale, BrandPageLayout } from '../repositories/ports.js';
import { cmToPt, PAGE_SIZES, type PageSize } from './geometry.js';
import type { NativeLayout } from './native.js';

/** ADR-700 d2: headings and names scale by this over the base scale. */
export const HEADING_FACTORS: Readonly<Record<BrandHeadingScale, number>> = Object.freeze({ COMPACT: 0.85, STANDARD: 1, FORMAL: 1.2 });

export interface ResolvedLayout {
  /** true = no layout: every value is the style's own and the renderer prints exactly what it printed before. */
  native: boolean;
  pageSize: PageSize;
  width: number;
  height: number;
  /** pdfmake's physical `[left, top, right, bottom]` in pt (RTL needs no swap). */
  margins: [number, number, number, number];
  contentWidth: number;
  contentHeight: number;
  /** The body size in pt and its scale over the style's own (k = base / native base). */
  base: number;
  k: number;
  lineHeight: number;
  /** The heading factor (COMPACT 0.85, STANDARD 1, FORMAL 1.2). */
  heading: number;
  /** The families to print in; null = the style's own fonts. */
  families: { body: FontFamily; heading: FontFamily } | null;
}

/** A size scaled by `factor`, to the nearest quarter point; `factor` 1 returns `n` untouched. */
export const scaled = (n: number, factor: number): number => (factor === 1 ? n : Math.round(n * factor * 4) / 4);

/**
 * The page a document prints on. `layout` null (never customised, PAGE_LAYOUT off, or a document issued without one)
 * is the style's native layout on A4. Margins below `floor` (what the style's own furniture needs: the running header
 * above, the footer band below) are raised to it.
 */
export function resolveLayout(input: { layout: BrandPageLayout | null; native: NativeLayout; floor?: Partial<Record<'top' | 'bottom', number>> }): ResolvedLayout {
  const { layout, native } = input;
  if (!layout) {
    const [width, height] = PAGE_SIZES.A4;
    const margins: [number, number, number, number] = [...native.margins];
    return { native: true, pageSize: 'A4', width, height, margins, contentWidth: width - margins[0] - margins[2], contentHeight: height - margins[1] - margins[3], base: native.base, k: 1, lineHeight: native.lineHeight, heading: 1, families: null };
  }
  const [width, height] = PAGE_SIZES[layout.pageSize];
  const top = Math.max(cmToPt(layout.marginTop), input.floor?.top ?? 0);
  const bottom = Math.max(cmToPt(layout.marginBottom), input.floor?.bottom ?? 0);
  const margins: [number, number, number, number] = [cmToPt(layout.marginLeft), top, cmToPt(layout.marginRight), bottom];
  return {
    native: false,
    pageSize: layout.pageSize,
    width,
    height,
    margins,
    contentWidth: width - margins[0] - margins[2],
    contentHeight: height - margins[1] - margins[3],
    base: layout.baseFontSize,
    k: layout.baseFontSize / native.base,
    lineHeight: layout.lineHeight,
    heading: HEADING_FACTORS[layout.headingScale] ?? 1,
    families: { body: familyOf(layout.bodyFont), heading: familyOf(layout.headingFont) },
  };
}
