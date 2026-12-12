import type { LedgerStore } from '../repositories/ports.js';
import type { StatementLine } from './build.js';

/** MUT-1830: the cheque a bounced-cheque reversal line names: its number and bank (never the account). */
export interface StatementChequeRef {
  number: string;
  bankCode: string;
  /** The bank's name as typed, for a bank outside the Israeli list; null otherwise. */
  bankName: string | null;
}

/** The cheque of each CHEQUE_BOUNCED reversal on a page, by line id; empty when the page has none. */
export async function chequeRefsFor(store: Pick<LedgerStore, 'cheques'>, organizationId: string, lines: readonly StatementLine[]): Promise<Map<string, StatementChequeRef>> {
  const bounced = lines.filter((l) => l.kind === 'PAYMENT_REVERSAL' && l.payment?.reversalReasonCode === 'CHEQUE_BOUNCED');
  if (bounced.length === 0) return new Map();
  const cheques = await store.cheques.forPayments(organizationId, [...new Set(bounced.map((l) => l.payment!.id))]);
  const refs = new Map<string, StatementChequeRef>();
  for (const line of bounced) {
    const cheque = cheques.get(line.payment!.id);
    if (cheque) refs.set(line.id, { number: cheque.number, bankCode: cheque.bankCode, bankName: cheque.bankName ?? null });
  }
  return refs;
}
