import { z } from '@hono/zod-openapi';

/**
 * MUT-2274: what a customer sees of one way to pay, on the statement link's page (`LiveStatement.pay`) and as the owner's
 * preview. Never a card number: a card is not a way to pay here at all.
 */
export const PayMethodPublicSchema = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('BANK_TRANSFER'),
      bankCode: z.string().nullable().openapi({ description: 'The Israeli bank code; the clients name the bank from it.' }),
      bankName: z.string().nullable().openapi({ description: 'A bank outside the Israeli list, by name.' }),
      branchCode: z.string().nullable(),
      accountNumber: z.string().nullable().openapi({ description: 'In full on the public page and for owners, co-owners and bookkeepers; "••" and the last 4 for others.' }),
      holderName: z.string().nullable(),
      iban: z.string().nullable(),
    }),
    z.object({ kind: z.literal('PAY_LINK'), url: z.string().openapi({ description: 'https only; opened with rel="noopener noreferrer".' }) }),
    z.object({ kind: z.literal('PHONE'), phone: z.string().openapi({ description: 'Business details’ phone, read live.' }) }),
    z.object({ kind: z.literal('OFFICE'), address: z.string(), city: z.string().nullable(), hours: z.string().nullable() }),
    z.object({ kind: z.literal('CHEQUE'), payee: z.string() }),
    z.object({ kind: z.literal('CASH') }),
  ])
  .openapi('PayMethodPublic');

export const LiveStatementPaySchema = z
  .object({ methods: z.array(PayMethodPublicSchema).openapi({ description: 'In the business’s order; empty when none resolve.' }) })
  .openapi('LiveStatementPay');

/** The beacon's methods and actions (the `pay_method_used` contract in docs/analytics/events.json). */
export const PAY_EVENT_METHODS = ['bank', 'pay_link', 'phone', 'office', 'cheque', 'cash'] as const;
export const PAY_EVENT_ACTIONS = ['copy', 'copy_all', 'call', 'maps', 'open'] as const;

export const PayEventRequestSchema = z
  .object({
    token: z.string().min(1).max(64),
    event: z.enum(['opened', 'used']),
    method: z.enum(PAY_EVENT_METHODS).optional().openapi({ description: '`used` only, required there.' }),
    action: z.enum(PAY_EVENT_ACTIONS).optional().openapi({ description: '`used` only, required there.' }),
  })
  .openapi('StatementPayEventRequest');
