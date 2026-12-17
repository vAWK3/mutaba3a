import { deriveStates } from '../../issuing/derive-states.js';
import { documentNumberLabel } from '../../issuing/labels.js';
import { isNoMoneyDocType, type IssuedDocType } from '../../issuing/types.js';
import type { HomeContext } from '../context.js';

/** The business Home's Documents section shows the newest five (ux.md §3). */
export const HOME_DOCUMENTS = 5;

export type HomeDocumentProblem = 'not_sent' | 'failed' | 'cancelled' | 'awaiting_allocation';

export interface HomeDocument {
  id: string;
  kind: IssuedDocType;
  /** As printed: "1042", "PR-0007", "QT-0003". */
  number: string;
  customerName: string | null;
  issuedOn: string;
  /** The only chip a row carries (status only when wrong); null when nothing is wrong. */
  problem: HomeDocumentProblem | null;
}

/**
 * MUT-2043 (ADR-630): the profile's newest documents (by document date, as the documents list sorts by default), with
 * at most one problem each, from the same derivation every document read uses (`deriveStates`): cancelled by a credit
 * note, a send that failed or bounced, or never sent or shared. Credit notes and quotes are not a customer's to chase,
 * so they carry no "not sent". `awaiting_allocation` is in the contract for MUT-2004's held issues, which are not
 * documents yet, so v1 never answers it. Empty where the caller can't issue (a document is an issuer's).
 */
export async function homeDocuments(ctx: HomeContext): Promise<HomeDocument[]> {
  if (!ctx.canIssue) return [];
  const { store, organization, today } = ctx;
  const page = await store.issuing.list(organization.id, { sort: 'date_desc' }, { limit: HOME_DOCUMENTS, cursor: null });
  const derived = await deriveStates(store, organization.id, page.items, today);
  return derived.map(({ document: d, state, delivery }) => {
    const failed = (delivery.emailState === 'FAILED' || delivery.emailState === 'BOUNCED') && delivery.state !== 'SENT';
    const chases = d.docType !== 'CREDIT_NOTE' && !isNoMoneyDocType(d.docType);
    const problem: HomeDocumentProblem | null = state.settlement === 'CANCELLED' ? 'cancelled' : failed ? 'failed' : chases && delivery.state === 'NOT_SENT' ? 'not_sent' : null;
    const name = (d.customer as { name?: unknown }).name;
    return { id: d.id, kind: d.docType, number: documentNumberLabel(d.docType, d.number), customerName: typeof name === 'string' && name.trim() ? name : null, issuedOn: d.documentDate, problem };
  });
}
