import { dataFingerprint } from '../books-check/fingerprint.js';
import { ledgerFindings } from '../books-check/rules/ledger-rules.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { releaseHeldEvents } from './partner-events/post.js';

/** MUT-1285: what a month close asks of the books. The routes name it by its shape only: local mode keeps no books. */
export interface LedgerClose {
  /** 409 LEDGER_FINDINGS_OPEN while the books and the records disagree up to the end of `month`, or an app's event waits there. */
  assertSettled(organization: Pick<Organization, 'id'>, month: string): Promise<void>;
  /** Whether the profile keeps books, for the event. */
  keepsBooks(organizationId: string): Promise<boolean>;
  /** Posts what waited for the reopened month. */
  reopened(organizationId: string, at: Date): Promise<void>;
}

export function ledgerClose(store: LedgerStore, logger: Pick<Logger, 'warn'>): LedgerClose {
  return {
    async assertSettled({ id }, month) {
      const facts = await store.generalLedger.audit(id);
      if (!facts) return;
      const end = `${month}-31`;
      const dismissed = new Map((await store.booksCheck.dismissals(id)).map((d) => [d.subjectKey, d.dataFingerprint]));
      const rules: Record<string, number> = {};
      // A control account's difference has no day: it blocks whichever month is closing.
      for (const f of ledgerFindings({ ...facts, partnerEventsHeld: 0 }, end)) {
        if ((f.subjectOn !== null && f.subjectOn > end) || dismissed.get(f.subjectKey) === dataFingerprint((f.fingerprintParts ?? []).map((part) => ({ id: part, version: 0 })))) continue;
        rules[f.rule] = (rules[f.rule] ?? 0) + 1;
      }
      const held = (await store.generalLedger.heldPartnerEvents(id)).filter((e) => e.occurredOn <= end).length;
      if (held > 0) rules.R25 = held;
      if (Object.keys(rules).length > 0) throw new ApiError('LEDGER_FINDINGS_OPEN', 'The books and the records do not agree yet; see Books check', { month, rules });
    },
    keepsBooks: async (id) => (await store.generalLedger.read(id)).books?.status === 'ACTIVE',
    async reopened(id, at) {
      try {
        await releaseHeldEvents(store, id, at);
      } catch (err) {
        // The month is open whatever happens here; the events still wait, and the next mapping saved tries them again.
        logger.warn({ err, organizationId: id }, 'general ledger: held events could not be posted after a reopen');
      }
    },
  };
}
