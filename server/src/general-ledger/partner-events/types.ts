import { z } from '@hono/zod-openapi';
import type { AccountChoice } from '../journal.js';

/**
 * MUT-1290 (ADR-565 d4-d6): the business events a partner app posts, and what each means for the books. Pure. An app sends
 * what happened; which accounts it lands on is decided here and by the accountant's mappings, never by the app. Every
 * amount is in the event currency's minor units.
 */
const LIMIT = 10_000_000_000_000;
const minor = z.number().int().min(0).max(LIMIT);
/** A day whose refunds outweigh its sales is below zero. */
const signed = z.number().int().min(-LIMIT).max(LIMIT);
const slug = z.string().regex(/^[a-z0-9_]{1,24}$/).openapi({ description: 'The card company, as the app names it: lower case letters, digits and underscores. Use the same one on the settlement.', example: 'isracard' });

export const PosDailyCloseSchema = z
  .object({
    issuedThroughMtb3a: z.boolean().openapi({ description: 'True when the day’s documents were issued through MTB3A: they already carry the sales, so only the tender reconciliation posts (cash over or short, tips, and card money moved to card clearing).' }),
    sales: z
      .array(
        z
          .object({
            rate: z.string().regex(/^(?:EXEMPT|ZERO|[1-9]\d{0,3})$/).openapi({ description: 'VAT rate in basis points, ZERO or EXEMPT.', example: '1800' }),
            netMinor: signed.openapi({ description: 'After discounts, before VAT.' }),
            vatMinor: signed,
          })
          .strict(),
      )
      .max(20),
    tenders: z
      .array(
        z
          .object({
            method: z.enum(['CASH', 'CARD', 'OTHER']),
            acquirer: slug.optional(),
            amountMinor: signed.openapi({ description: 'What was taken, tips included; for cash, what was counted.' }),
            tipsMinor: minor.default(0).openapi({ description: 'The part of `amountMinor` that is tips.' }),
          })
          .strict(),
      )
      .max(40),
    overShortMinor: signed.default(0).openapi({ description: 'Counted cash less expected cash: above zero is over, below is short.' }),
    discountsMinor: minor.optional().openapi({ description: 'For information; it posts nothing.' }),
  })
  .strict()
  .openapi('LedgerEventPosDailyClose', { description: 'A Z close. The tenders add up to the sales, their VAT, the tips and the cash over or short.' });

export const PosCashOverShortSchema = z
  .object({ direction: z.enum(['over', 'short']), amountMinor: minor.min(1) })
  .strict()
  .openapi('LedgerEventPosCashOverShort', { description: 'A cash difference found outside a Z close. One the close already carries is not sent again.' });

export const CardSettlementSchema = z
  .object({
    acquirer: slug,
    grossMinor: minor.min(1),
    feeNetMinor: minor,
    feeVatMinor: minor,
    depositedMinor: minor,
  })
  .strict()
  .openapi('LedgerEventCardSettlement', { description: 'The card company paid the bank. The gross is the deposit, the fee and the fee’s VAT.' });

const DEDUCTION_KINDS = ['income_tax', 'national_insurance', 'pension', 'training_fund', 'other'] as const;
const EMPLOYER_COST_KINDS = ['national_insurance', 'pension', 'severance', 'training_fund', 'other'] as const;
export const PayrollRunSummarySchema = z
  .object({
    period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).openapi({ description: 'The month the pay is for, YYYY-MM.' }),
    grossPayMinor: minor.min(1),
    deductions: z.array(z.object({ kind: z.enum(DEDUCTION_KINDS), amountMinor: minor }).strict()).max(DEDUCTION_KINDS.length).openapi({ description: 'Withheld from the employees, one row per kind.' }),
    employerCosts: z.array(z.object({ kind: z.enum(EMPLOYER_COST_KINDS), amountMinor: minor }).strict()).max(EMPLOYER_COST_KINDS.length).openapi({ description: 'What the employer pays on top, one row per kind.' }),
    netPayMinor: minor,
  })
  .strict()
  .openapi('LedgerEventPayrollRunSummary', { description: 'One approved payroll run, in totals only: never an employee, a name or a count. Gross pay is the deductions and the net pay.' });

/** One side of the entry: a role of the event (posts where the accountant mapped it) or a fixed account. Below zero, it is the other side. */
export interface EventLine {
  to: string | AccountChoice;
  side: 'DEBIT' | 'CREDIT';
  amountMinor: bigint;
}

/** Where a role posts until the accountant maps it: an account choice, a template account's code, another event's role, or nowhere (held). */
export type RoleDefault = AccountChoice | { code: string } | { sameAs: { type: string; role: string } } | null;

interface EventType<S extends z.ZodTypeAny> {
  schema: S;
  /** Why its figures do not add up, or null. */
  refusal(payload: z.output<S>): string | null;
  lines(payload: z.output<S>, books: { template: string }): EventLine[];
  defaultOf(role: string): RoleDefault;
}
const define = <S extends z.ZodTypeAny>(type: EventType<S>): EventType<S> => type;

const sum = <T>(rows: readonly T[], of: (row: T) => number): number => rows.reduce((total, row) => total + of(row), 0);
const once = (rows: readonly { kind: string }[]) => new Set(rows.map((r) => r.kind)).size === rows.length;
const dr = (to: EventLine['to'], amount: number): EventLine => ({ to, side: 'DEBIT', amountMinor: BigInt(amount) });
const cr = (to: EventLine['to'], amount: number): EventLine => ({ to, side: 'CREDIT', amountMinor: BigInt(amount) });

const CASH: AccountChoice = { map: 'PAYMENT_METHOD', key: 'CASH' };
/** Where a card payment recorded through MTB3A sits (rules/shared.ts). */
const RECORDED_CARD: AccountChoice = { map: 'PAYMENT_METHOD', key: 'CARD' };
const cardRole = (acquirer: string | undefined) => (acquirer ? `card_${acquirer}` : 'card');
const isCard = (role: string) => role === 'card' || role.startsWith('card_');

export const EVENT_TYPES = {
  'pos.daily_close': define({
    schema: PosDailyCloseSchema,
    refusal({ sales, tenders, overShortMinor }) {
      if (sum(tenders, (t) => t.amountMinor) !== sum(sales, (s) => s.netMinor + s.vatMinor) + sum(tenders, (t) => t.tipsMinor) + overShortMinor) return 'TENDERS_DIFFER';
      if (sales.some((s) => (s.rate === 'ZERO' || s.rate === 'EXEMPT') && s.vatMinor !== 0)) return 'VAT_ON_ZERO_RATE';
      if (tenders.some((t) => t.acquirer && t.method !== 'CARD')) return 'ACQUIRER_NOT_CARD';
      return null;
    },
    lines({ issuedThroughMtb3a, sales, tenders, overShortMinor }) {
      const roleOf = (t: (typeof tenders)[number]) => (t.method === 'CARD' ? cardRole(t.acquirer) : t.method === 'CASH' ? 'cash' : 'other_tender');
      const tips = tenders.map((t) => cr('tips', t.tipsMinor));
      if (!issuedThroughMtb3a) {
        return [...tenders.map((t) => dr(roleOf(t), t.amountMinor)), ...sales.flatMap((s) => [cr(`sales_${s.rate.toLowerCase()}`, s.netMinor), cr({ role: 'VAT_OUTPUT' }, s.vatMinor)]), ...tips, cr('cash_over_short', overShortMinor)];
      }
      // The documents put the sales' money in cash and wherever a card payment is recorded: card money moves on to clearing.
      return [
        ...tenders.flatMap((t) => (t.method === 'CARD' ? [dr(roleOf(t), t.amountMinor), cr(RECORDED_CARD, t.amountMinor - t.tipsMinor)] : [dr(roleOf(t), t.tipsMinor)])),
        ...tips, dr('cash', overShortMinor), cr('cash_over_short', overShortMinor),
      ];
    },
    defaultOf(role) {
      if (role === 'cash') return CASH;
      if (isCard(role)) return { role: 'CARD_CLEARING_DEFAULT' };
      if (role === 'cash_over_short') return { role: 'EXPENSE_UNCATEGORISED' };
      if (role.startsWith('sales_')) return { map: 'INCOME_RATE', key: role.slice('sales_'.length).toUpperCase() };
      return null;
    },
  }),
  'pos.cash_over_short': define({
    schema: PosCashOverShortSchema,
    refusal: () => null,
    lines: ({ direction, amountMinor }) => (direction === 'over' ? [dr('cash', amountMinor), cr('cash_over_short', amountMinor)] : [dr('cash_over_short', amountMinor), cr('cash', amountMinor)]),
    defaultOf: (role) => ({ sameAs: { type: 'pos.daily_close', role } }),
  }),
  'card.settlement': define({
    schema: CardSettlementSchema,
    refusal: ({ grossMinor, feeNetMinor, feeVatMinor, depositedMinor }) => (grossMinor === feeNetMinor + feeVatMinor + depositedMinor ? null : 'SETTLEMENT_DIFFERS'),
    lines({ acquirer, grossMinor, feeNetMinor, feeVatMinor, depositedMinor }, { template }) {
      // As a purchase's input VAT (rules/shared.ts `purchaseSplit`): a dealer who takes none back bears it as cost.
      const reclaims = template !== 'EXEMPT' && template !== 'NONPROFIT';
      return [dr('bank', depositedMinor), dr('card_fee', reclaims ? feeNetMinor : feeNetMinor + feeVatMinor), dr({ role: 'VAT_INPUT' }, reclaims ? feeVatMinor : 0), cr(`clearing_${acquirer}`, grossMinor)];
    },
    defaultOf(role) {
      if (role === 'bank') return { map: 'PAYMENT_METHOD', key: 'BANK' };
      if (role === 'card_fee') return { code: '5500' };
      // The account the Z close left the money in, so the settlement clears it.
      return role.startsWith('clearing_') ? { sameAs: { type: 'pos.daily_close', role: `card_${role.slice('clearing_'.length)}` } } : null;
    },
  }),
  'payroll.run_summary': define({
    schema: PayrollRunSummarySchema,
    refusal({ grossPayMinor, deductions, employerCosts, netPayMinor }) {
      if (!once(deductions) || !once(employerCosts)) return 'KIND_REPEATED';
      return grossPayMinor === sum(deductions, (d) => d.amountMinor) + netPayMinor ? null : 'GROSS_DIFFERS';
    },
    lines: ({ grossPayMinor, deductions, employerCosts, netPayMinor }) => [
      dr('gross_pay', grossPayMinor),
      ...employerCosts.map((e) => dr(`employer_${e.kind}`, e.amountMinor)),
      cr('net_pay_due', netPayMinor),
      ...[...deductions, ...employerCosts].map((row) => cr(`${row.kind}_due`, row.amountMinor)),
    ],
    // What is owed to the employees and the authorities has no template account: held until the accountant says where.
    defaultOf: (role) => (role === 'gross_pay' ? { code: '5400' } : role.startsWith('employer_') ? { code: '5410' } : null),
  }),
} as const;

export type PartnerEventKind = keyof typeof EVENT_TYPES;
/** Named so an app can plan for them; refused until their module exists. */
export const RESERVED_EVENT_TYPES = ['goods.received', 'stock.movement'] as const;
export const PARTNER_EVENT_KINDS = Object.keys(EVENT_TYPES) as [PartnerEventKind, ...PartnerEventKind[]];

/** Any of the types, its payload read as that type's: each entry's functions only ever see their own payload. */
export const eventTypeOf = (type: PartnerEventKind) => EVENT_TYPES[type] as unknown as EventType<z.ZodTypeAny>;
