import type { HostedProfile, IssuedDocType } from '../api/client';
import { lengthBucket } from '../pages/views/issued/documentLog';
import { trackPortal } from './portalAnalytics';

/**
 * MUT-1909 (contract 2.147.0, epic MUT-1586): a document's history and internal notes. Closed lists only; never the
 * note's text, a name, a number or an amount.
 */
const docTypeOf = (docType: IssuedDocType) => docType.toLowerCase();

/** Who is writing: an owner, a member (bookkeeper, submitter) or an accountant working on the client's books. */
export function noteAuthorKind(profile: Pick<HostedProfile, 'owned' | 'role'>): 'owner' | 'member' | 'accountant' {
  if (profile.owned || profile.role === 'OWNER') return 'owner';
  return profile.role ? 'member' : 'accountant';
}

/** Once per page view, on the first open of the History row (by the row, or by the Delivery fact's link). */
export function trackDocumentHistoryOpened(docType: IssuedDocType, from: 'page' | 'panel', via: 'delivery' | 'row'): void {
  void trackPortal('document_history_opened', { doc_type: docTypeOf(docType), from, via });
}

export function trackDocumentNoteAdded(docType: IssuedDocType, body: string, by: 'owner' | 'member' | 'accountant'): void {
  void trackPortal('document_note_added', { doc_type: docTypeOf(docType), length_bucket: lengthBucket(body), by });
}

export function trackDocumentNoteEdited(): void {
  void trackPortal('document_note_edited', {});
}

export function trackDocumentNoteDeleted(): void {
  void trackPortal('document_note_deleted', {});
}
