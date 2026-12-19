import { useT } from '../../../lib/i18n/core';
import type { BusinessBrand, IssuerDetails } from '../../api/client';
import { isAccentKey, type LetterheadChoice } from '../invoicing/letterheadAccents';
import { DEFAULT_INK, type PaperModel } from '../invoicing/setupSteps';

/**
 * MUT-2107 (epic MUT-2105, ADR-700): the rules of the "Page and font" editor, pure so each is a unit test. The ranges
 * and steps are the server's (`pageLayoutBounds`); nothing here knows a number.
 */
export type SavedPageLayout = BusinessBrand['effectivePageLayout'];
export type PageLayoutBounds = BusinessBrand['pageLayoutBounds'];

export const FAMILIES = ['Sans', 'Serif', 'Plex'] as const;
export type Family = (typeof FAMILIES)[number];
export const HEADING_SCALES = ['COMPACT', 'STANDARD', 'FORMAL'] as const;
export type HeadingScale = (typeof HEADING_SCALES)[number];
export const PAGE_SIZES = ['A4', 'LETTER'] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

/** The whole layout as the PUT takes it: fonts as family ids. */
export interface PageLayoutDraft {
  pageSize: PageSize;
  marginTop: number;
  marginBottom: number;
  marginLeft: number;
  marginRight: number;
  bodyFont: Family;
  headingFont: Family;
  baseFontSize: number;
  lineHeight: number;
  headingScale: HeadingScale;
}
export type NumberField = keyof PageLayoutBounds;
export const MARGIN_FIELDS = ['marginTop', 'marginRight', 'marginBottom', 'marginLeft'] as const satisfies readonly NumberField[];
export const NUMBER_FIELDS = [...MARGIN_FIELDS, 'baseFontSize', 'lineHeight'] as const satisfies readonly NumberField[];

/** A page size, margin or spacing from text (not an amount: the portal's rule against Number is about money). */
// eslint-disable-next-line no-restricted-syntax
const parseSize = (text: string): number => Number.parseFloat(text);

/** The family a stored font name prints in (the server's `familyOf`): an id as is, a Malafat name by its nearest family. */
export function familyOf(name: string): Family {
  const id = FAMILIES.find((family) => family === name);
  if (id) return id;
  const lower = name.toLowerCase();
  if (lower.includes('plex')) return 'Plex';
  if (lower.includes('serif') || lower.includes('frank') || lower.includes('david')) return 'Serif';
  return 'Sans';
}

export const draftOf = (layout: SavedPageLayout): PageLayoutDraft => ({
  pageSize: layout.pageSize,
  marginTop: layout.marginTop,
  marginBottom: layout.marginBottom,
  marginLeft: layout.marginLeft,
  marginRight: layout.marginRight,
  bodyFont: familyOf(layout.bodyFont),
  headingFont: familyOf(layout.headingFont),
  baseFontSize: layout.baseFontSize,
  lineHeight: layout.lineHeight,
  headingScale: layout.headingScale,
});

/** What the editor shows: the saved layout when customised, else the style's own (`effectivePageLayout`). */
export const shownLayoutOf = (brand: Pick<BusinessBrand, 'effectivePageLayout'>): PageLayoutDraft => draftOf(brand.effectivePageLayout);

export function changedKeys(before: PageLayoutDraft, after: PageLayoutDraft): Array<keyof PageLayoutDraft> {
  return (Object.keys(after) as Array<keyof PageLayoutDraft>).filter((key) => before[key] !== after[key]);
}
export const sameLayout = (a: PageLayoutDraft, b: PageLayoutDraft): boolean => changedKeys(a, b).length === 0;

/** A number without float noise (0.30000000000000004 → 0.3). */
export function roundToStep(value: number, step: number): number {
  const decimals = (String(step).split('.')[1] ?? '').length;
  return parseSize((Math.round(value / step) * step).toFixed(decimals));
}

/**
 * A typed value on commit: read (a comma is a decimal point), rounded to the server's step and held to the field's bounds.
 * `outOfRange` is true when the typed number was outside them (the range line shows until the next valid edit); text that
 * is not a number keeps `current`.
 */
export function commitNumber(bounds: PageLayoutBounds, field: NumberField, typed: string, current: number): { value: number; outOfRange: boolean } {
  const bound = bounds[field];
  const parsed = parseSize(typed.trim().replace(',', '.'));
  if (typed.trim() === '' || !Number.isFinite(parsed)) return { value: current, outOfRange: false };
  const stepped = roundToStep(parsed, bound.step);
  const value = roundToStep(Math.min(bound.max, Math.max(bound.min, stepped)), bound.step);
  return { value, outOfRange: stepped < bound.min || stepped > bound.max };
}

/** Size and margins as shown: `11`, `10.5`, never `11.0`. */
export const showNumber = (value: number): string => String(parseSize(value.toFixed(2)));

/** The row's value: `A4 · Frank Ruhl 11 · Formal`, from the words the caller gives. */
export function summaryOf(layout: PageLayoutDraft, words: { pageSize: string; family: string; scale: string }): string {
  return `${words.pageSize} · ${words.family} ${showNumber(layout.baseFontSize)} · ${words.scale}`;
}

/** The kept draft of each profile for the session (✕, Escape, the overlay and Back keep it; only Cancel and a save drop it). */
const kept = new Map<string, PageLayoutDraft>();
export const keptDraft = (profileId: string): PageLayoutDraft | undefined => kept.get(profileId);
export function keepDraft(profileId: string, draft: PageLayoutDraft | null): void {
  if (draft) kept.set(profileId, draft);
  else kept.delete(profileId);
}

/** The row flashes once after a save: the drawer is gone and the panel is drawn again by then, so the mark outlives both. */
const FLASH_MS = 1500;
let flashedAt = 0;
export const markPageLayoutSaved = (): void => {
  flashedAt = Date.now();
};
export const pageLayoutJustSaved = (): boolean => Date.now() - flashedAt < FLASH_MS;

/** `brand_page_layout_saved`: closed lists and booleans only (docs/analytics/events.json). */
export function savedEventProps(before: PageLayoutDraft, after: PageLayoutDraft, fromDefault: boolean): Record<string, string | boolean> {
  const changed = new Set(changedKeys(before, after));
  const any = (...keys: Array<keyof PageLayoutDraft>) => keys.some((key) => changed.has(key));
  return {
    page_size: after.pageSize === 'LETTER' ? 'letter' : 'a4',
    heading_scale: after.headingScale.toLowerCase(),
    body_family: after.bodyFont.toLowerCase(),
    heading_family: after.headingFont.toLowerCase(),
    page_size_changed: any('pageSize'),
    margins_changed: any('marginTop', 'marginBottom', 'marginLeft', 'marginRight'),
    fonts_changed: any('bodyFont', 'headingFont'),
    base_size_changed: any('baseFontSize'),
    line_height_changed: any('lineHeight'),
    heading_scale_changed: any('headingScale'),
    from_default: fromDefault,
  };
}

/** The URL key that opens the drawer (DESIGN.md: a drawer is a URL key). */
export const PAGE_LAYOUT_KEY = 'pageLayout';

/** MUT-2107: the feature flag the server names in /v1/me (PAGE_LAYOUT, which needs the second look). */
export const pageLayoutOn = (me: { user: { features: readonly string[] } } | null | undefined): boolean => me?.user.features.includes('page_layout') === true;

export const FAMILY_NAME: Record<Family, string> = { Sans: 'Assistant', Serif: 'Frank Ruhl', Plex: 'IBM Plex' };

/** The saved letterhead as the preview takes it (the drawer changes the page, not the look). */
export function savedLookOf(issuer: IssuerDetails | null): LetterheadChoice & { ink: PaperModel['ink']; footer: string } {
  return {
    style: (issuer?.documentStyle ?? 'PROFESSIONAL') as LetterheadChoice['style'],
    accent: isAccentKey(issuer?.accent) ? issuer.accent : null,
    language: (issuer?.defaultLanguage ?? 'he') as LetterheadChoice['language'],
    signLine: issuer?.signLine ?? false,
    signerName: issuer?.signerName ?? '',
    ink: (issuer?.ink ?? DEFAULT_INK) as PaperModel['ink'],
    footer: issuer?.footerNote ?? '',
  };
}

/** The words that name a layout: its page size, body family and heading scale. */
export function useLayoutSummary(): (layout: PageLayoutDraft) => string {
  const t = useT();
  return (layout) => summaryOf(layout, { pageSize: t(layout.pageSize === 'A4' ? 'hosted.pageLayout.a4' : 'hosted.pageLayout.letter'), family: FAMILY_NAME[layout.bodyFont], scale: t(`hosted.pageLayout.scale.${layout.headingScale}`) });
}
