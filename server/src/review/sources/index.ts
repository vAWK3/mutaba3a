import { agentExpenseSource } from './agent-expenses.js';
import { statementSource } from './bank-statements.js';
import { inboxSource } from './inbox.js';
import { invoiceSource } from './income-invoices.js';
import { receiptSource } from './receipts.js';
import type { ReviewSource } from '../types.js';

/**
 * Every intake source To review reads, in one list. A new source (MUT-1391 Claude batches, MUT-1483 cheques) adds its
 * adapter file and one line here, in its own ticket; the route, the merge and the counts need no change.
 */
export const REVIEW_SOURCES_REGISTRY: readonly ReviewSource[] = [receiptSource, invoiceSource, statementSource, inboxSource, agentExpenseSource];
