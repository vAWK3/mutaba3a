import { useEffect, useState } from 'react';
import type { LetterheadPreviewRequest } from '../../api/client';
/**
 * MUT-1615: the accent presets the picker offers, in the server's order (issuing/types.ts ACCENTS; the portal may not
 * import server code). Their colours live in letterheadDesign.css; the server draws the PDF, so these are only keys.
 */
export const ACCENT_KEYS = ['blue', 'graphite', 'green', 'violet', 'wine', 'copper'] as const;
export type AccentKey = (typeof ACCENT_KEYS)[number];
/** MUT-1883: each accent's colour as `#rrggbb` (letterheadDesign.css's swatches), offered as brand colour suggestions. */
export const ACCENT_HEX: Readonly<Record<AccentKey, string>> = { blue: '#1b3a8c', graphite: '#2e3138', green: '#0f5c55', violet: '#5e439e', wine: '#8a2340', copper: '#8a4a12' };
export type StyleKey = 'PROFESSIONAL' | 'MODERN' | 'MINIMAL';

/** Each style's accent while the profile has picked none. */
export const STYLE_DEFAULT_ACCENT: Readonly<Record<StyleKey, AccentKey>> = { PROFESSIONAL: 'blue', MODERN: 'green', MINIMAL: 'graphite' };

export const isAccentKey = (value: unknown): value is AccentKey => typeof value === 'string' && (ACCENT_KEYS as readonly string[]).includes(value);

/** The accent a choice prints in: the picked one, else its style's default. */
export const accentOfChoice = (style: StyleKey, picked: AccentKey | null): AccentKey => picked ?? STYLE_DEFAULT_ACCENT[style];

/** The document-look switch the server names in /v1/me features (DOCUMENT_LOOK_V2). */
export const documentLookOn = (me: { user: { features: readonly string[] } } | null | undefined): boolean => me?.user.features.includes('document_look') === true;

/** MUT-1615 (ux.md §10): a change is drawn once the person stops for this long. */
export const PREVIEW_DEBOUNCE_MS = 300;
export const SAMPLES = ['TAX_INVOICE', 'RECEIPT', 'PAYMENT_REQUEST'] as const;
export type Sample = (typeof SAMPLES)[number];

/** What the person has chosen so far, saved or not. */
export interface LetterheadChoice {
  style: StyleKey;
  /** The picked accent, or null for the style's default. */
  accent: AccentKey | null;
  language: 'he' | 'ar' | 'en';
  signLine: boolean;
  signerName: string;
}

/** The value, once it has stopped changing for `ms`. */
export function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

export const previewBodyOf = (choice: LetterheadChoice, sample: Sample): LetterheadPreviewRequest => ({
  style: choice.style,
  accent: choice.accent,
  language: choice.language,
  signLine: choice.signLine,
  signerName: choice.signerName.trim() || null,
  sample,
});

