import { trackPortal } from './portalAnalytics';

export type NoteMarkSource = 'to_issue' | 'note_page' | 'toast';

/** MUT-2568 (contract 2.278.0): a delivery note marked not for invoice or brought back. Closed lists only; never the note, a client or an amount. */
export function trackNoteMark(value: boolean, source: NoteMarkSource): void {
  void trackPortal('delivery_note_mark_changed', { action: value ? 'marked' : 'unmarked', source });
}
