import { SUPPORT_CATEGORIES, type SupportCategory } from './categories';

/**
 * MUT-1384 (AC6): the question being written, kept on this device until it is sent, so closing the drawer or reloading
 * loses nothing. Storage can be blocked (private windows): every read and write is guarded, and a draft that can't be
 * kept simply isn't.
 */
export const SUPPORT_DRAFT_KEY = 'mtb3a-support-draft';

export interface SupportDraft {
  category: SupportCategory | null;
  body: string;
}

function isCategory(value: unknown): value is SupportCategory {
  return typeof value === 'string' && (SUPPORT_CATEGORIES as readonly string[]).includes(value);
}

export function readDraft(): SupportDraft | null {
  try {
    const raw = localStorage.getItem(SUPPORT_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { category?: unknown; body?: unknown };
    if (typeof parsed.body !== 'string') return null;
    if (parsed.category !== null && !isCategory(parsed.category)) return null;
    return { category: parsed.category, body: parsed.body };
  } catch {
    return null;
  }
}

export function saveDraft(draft: SupportDraft): void {
  try {
    if (!draft.body.trim()) {
      localStorage.removeItem(SUPPORT_DRAFT_KEY);
      return;
    }
    localStorage.setItem(SUPPORT_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Storage blocked or full: the draft lives only while the drawer is open.
  }
}

export function clearDraft(): void {
  try {
    localStorage.removeItem(SUPPORT_DRAFT_KEY);
  } catch {
    // Nothing kept, nothing to clear.
  }
}
