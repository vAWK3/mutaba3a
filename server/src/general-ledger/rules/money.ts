import type { ChequeRecord, ConversionRecord } from '../../repositories/ports.js';
import type { SourceRef, SourceRule } from '../journal.js';
import { CHEQUES_IN_HAND, CHEQUES_ISSUED, entryRate, line, settledAccount, type Money } from './shared.js';

/** MUT-1282: money moving between the business's own accounts. */
const BANK: Money = { method: 'BANK', paymentAccountId: null, paymentAccountKind: null, byCheque: false };

export const conversionRule: SourceRule<ConversionRecord> = {
  propose: (c) => ({
    entryDate: c.occurredOn, gap: 'FX_DIFFERENCE', sourceVersion: c.version,
    lines: [line(settledAccount(BANK), 'DEBIT', c.toAmountMinor, c.toCurrency), line(settledAccount(BANK), 'CREDIT', c.amountMinor, c.currency)],
  }),
};

export interface ChequeSnapshot {
  cheque: ChequeRecord;
  /** The payment, bill payment or expense it carries; null when that posts nothing now (reversed, deleted). */
  owner: { ref: SourceRef; paymentAccountId: string | null } | null;
}

/**
 * Its owner posted it as a cheque in hand (or issued); this moves it to the bank once the bank has it. A bounced or returned
 * cheque posts nothing: its deposit and its payment are both undone. The bank's fee is an expense of its own.
 */
export const chequeRule: SourceRule<ChequeSnapshot> = {
  needs: ({ owner }) => (owner ? [owner.ref] : []),
  propose({ cheque: c, owner }, context) {
    const received = c.direction === 'RECEIVED';
    if (!owner || !(received ? c.state === 'DEPOSITED' || c.state === 'CLEARED' : c.state === 'CLEARED')) return null;
    const bank = settledAccount({ ...BANK, paymentAccountId: owner.paymentAccountId, paymentAccountKind: 'BANK' });
    const dimensions = { paymentAccountId: owner.paymentAccountId };
    return {
      // The deposit is the event: clearing it later moves `stateOn`, not the money.
      entryDate: context.live?.entryDate ?? c.stateOn, gap: 'ROUNDING', sourceVersion: c.version, fixedRate: entryRate(context.entryOf(owner.ref)),
      lines: [
        line(received ? CHEQUES_IN_HAND : CHEQUES_ISSUED, received ? 'CREDIT' : 'DEBIT', c.amountMinor, c.currency, { dimensions }),
        line(bank, received ? 'DEBIT' : 'CREDIT', c.amountMinor, c.currency, { dimensions }),
      ],
    };
  },
};
