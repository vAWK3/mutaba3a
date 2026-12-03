export type EmailDoor = 'strip' | 'settings' | 'client_books';

/**
 * MUT-1077: which door opened the receipts-by-email drawer, for the `receipt_email_sheet_opened` event. The drawer's own
 * URL key carries no door, so the strip and the client book say theirs here just before opening; the You › Account row
 * says nothing and reads as `settings`. Read once by the drawer.
 */
let next: EmailDoor | null = null;

export const markEmailDoor = (door: EmailDoor): void => {
  next = door;
};

export function takeEmailDoor(): EmailDoor {
  const door = next ?? 'settings';
  next = null;
  return door;
}
