import { ApiError, apiErrorReason, type Schemas } from '../../api/client';

/**
 * MUT-998 (epic MUT-989, ADR-396): the employee's upload page, as pure rules. The page knows only what the check answers
 * (the first name, and each item's key, names and PENDING or DONE) and what this visit uploaded. Nothing else of the
 * employee, the business or any file ever reaches it.
 */

export type GuestItem = Schemas['UploadLinkCheck']['items'][number];

/** What the page is doing: asking for the item at `index`, or finished. Required items come first, the server's order inside each kind. */
export function askOrder(items: readonly GuestItem[]): GuestItem[] {
  const open = items.filter((item) => item.status === 'PENDING');
  return [...open.filter((item) => item.required), ...open.filter((item) => !item.required)];
}

/** The next item to ask for: the first in `askOrder` that this visit has neither uploaded nor passed. */
export function nextItem(items: readonly GuestItem[], settled: ReadonlySet<string>): GuestItem | null {
  return askOrder(items).find((item) => !settled.has(item.key)) ?? null;
}

/** "2 of 5": the item's place among everything asked for this visit. */
export function progressOf(items: readonly GuestItem[], settled: ReadonlySet<string>): { n: number; total: number } {
  const asked = askOrder(items);
  return { n: Math.min(asked.filter((item) => settled.has(item.key)).length + 1, asked.length), total: asked.length };
}

/** The link no longer works: unknown, expired or revoked all answer one 404 (ADR-396, no oracle); a 410 is treated the same. */
export function isDeadLink(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 410);
}

/** The owner confirmed this item or set it aside while the page was open: nothing to send, move on. */
export function isItemClosed(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && apiErrorReason(error) === 'ITEM_CLOSED';
}

export const GUEST_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/heic'] as const;
export const GUEST_FILE_MAX_BYTES = 15 * 1024 * 1024;

/** A phone's HEIC photo can arrive with no type: the extension then names it. */
export function mimeOf(file: Pick<File, 'type' | 'name'>): string {
  if (file.type) return file.type === 'image/heif' ? 'image/heic' : file.type;
  const ext = file.name.split('.').pop()?.toLowerCase();
  return ext === 'heic' || ext === 'heif' ? 'image/heic' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : ext === 'pdf' ? 'application/pdf' : '';
}

export function guestFileProblem(file: Pick<File, 'type' | 'name' | 'size'>): 'type' | 'size' | null {
  if (!(GUEST_FILE_TYPES as readonly string[]).includes(mimeOf(file))) return 'type';
  return file.size > GUEST_FILE_MAX_BYTES ? 'size' : null;
}

const TAB_KEY = 'mtb3a.uploadLink';

/** The token is kept for this tab only, so a reload after the fragment is stripped still works. */
export function rememberToken(token: string): void {
  try {
    sessionStorage.setItem(TAB_KEY, token);
  } catch {
    // Private mode or storage off: the page works until it is reloaded.
  }
}

export function rememberedToken(): string | null {
  try {
    return sessionStorage.getItem(TAB_KEY);
  } catch {
    return null;
  }
}
