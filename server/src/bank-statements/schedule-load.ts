import { z } from '@hono/zod-openapi';
import { todayIn, type IsoDate } from '../dates.js';
import type { LedgerStore, Organization, PaymentAccountKind } from '../repositories/ports.js';
import { PaymentAccountKindSchema } from '../schemas.js';
import { statementScheduleOf, type StatementDaySource, type StatementState } from './statement-schedule.js';

/**
 * MUT-2088 (ADR-640): one loader for both reads of the statement schedule (`GET /v1/bank-statements/schedule` and
 * `statements` on the business Home). One account list and one narrow reads query; dates only, never an amount, and
 * nothing here is logged (no tail, label or day).
 */
export interface StatementScheduleItem {
  paymentAccountId: string;
  kind: PaymentAccountKind;
  label: string | null;
  issuer: string | null;
  tail: string;
  expectedDay: number;
  source: StatementDaySource;
  state: StatementState;
  dueOn: IsoDate;
  lastAddedOn: IsoDate | null;
  readId: string | null;
}

const STATE_ORDER: Record<StatementState, number> = { LATE: 0, TO_CONFIRM: 1, DUE: 2, ADDED: 3 };

export const StatementScheduleItemSchema = z
  .object({
    paymentAccountId: z.string().uuid(),
    kind: PaymentAccountKindSchema,
    label: z.string().nullable(),
    issuer: z.string().nullable().openapi({ description: 'A card’s issuer; null on a bank account.' }),
    tail: z.string().regex(/^\d{4}$/),
    expectedDay: z.number().int().min(1).max(28).openapi({ description: 'The day of the month the statement is expected.' }),
    source: z.enum(['DEFAULT', 'LEARNED', 'CHOSEN']).openapi({ description: 'DEFAULT: day 1 until learned. LEARNED: the median upload day of the person’s confirmed statements, from two different months. CHOSEN: the person set it.' }),
    state: z.enum(['ADDED', 'TO_CONFIRM', 'DUE', 'LATE']).openapi({ description: 'ADDED: this month’s is in. TO_CONFIRM: uploaded, waiting for Confirm. DUE: expected, not late (an account that never had a statement is never late). LATE: from the 5th day after the expected day.' }),
    dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).openapi({ format: 'date', description: 'The day the open statement was (or the next one is) expected.' }),
    lastAddedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().openapi({ format: 'date', description: 'The day the newest confirmed statement was uploaded.' }),
    readId: z.string().uuid().nullable().openapi({ description: 'With TO_CONFIRM: the upload waiting to be confirmed.' }),
  })
  .openapi('StatementScheduleItem', { description: 'MUT-2088 (ADR-640): one live card or bank account’s statement day and whether it is in. Dates only, never an amount.' });

export async function loadStatementSchedule(store: LedgerStore, organization: Pick<Organization, 'id' | 'timezone'>, now: Date): Promise<StatementScheduleItem[]> {
  const today = todayIn(organization.timezone, now);
  const [accounts, reads] = await Promise.all([store.paymentAccounts.list(organization.id, { includeArchived: false }), store.bankStatementReads.scheduleReads(organization.id)]);
  const byAccount = new Map<string, typeof reads>();
  for (const r of reads) byAccount.set(r.paymentAccountId, [...(byAccount.get(r.paymentAccountId) ?? []), r]);
  const items = accounts.map((a) => {
    const schedule = statementScheduleOf({ today, timezone: organization.timezone, account: { statementDay: a.statementDay ?? null }, reads: byAccount.get(a.id) ?? [] });
    const item: StatementScheduleItem = { paymentAccountId: a.id, kind: a.kind, label: a.label, issuer: a.kind === 'CARD' ? (a.issuer ?? null) : null, tail: a.tail, ...schedule };
    return { item, createdAt: a.createdAt.getTime(), id: a.id };
  });
  items.sort((x, y) => STATE_ORDER[x.item.state] - STATE_ORDER[y.item.state] || x.item.dueOn.localeCompare(y.item.dueOn) || x.createdAt - y.createdAt || x.id.localeCompare(y.id));
  return items.map((i) => i.item);
}
