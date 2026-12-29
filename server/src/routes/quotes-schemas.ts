import { z } from '@hono/zod-openapi';
import { SENT_QUOTE_STATES } from '../issuing/quote-rounds.js';
import { CurrencySchema, DocumentLanguageSchema, IsoDateSchema, QuoteAcceptanceSchema } from '../schemas.js';

/** MUT-2545 (ADR-764): the quotes page, a quote's rounds and quotes not sent yet. */
const SINCE = 'Since 1.596.0-mut2545.';
const uuid = z.string().uuid();
const SentStateSchema = z.enum(SENT_QUOTE_STATES).openapi({
  description: 'Read from the latest round. closed: cancelled, invoiced in full, or past its date with no yes. confirmed: accepted, or part of it is invoiced. changes_asked: the customer asked on the link. with_customer: the rest.',
});
/** As typed: a draft may be unfinished, so an amount is only bounded here and checked when it is sent. */
const Typed = z.string().max(20);

export const QuoteDraftIdParamSchema = z.object({ draftId: uuid.openapi({ param: { name: 'draftId', in: 'path' } }) });

export const QuoteDraftBodySchema = z
  .object({
    customerId: uuid.nullable(),
    replacesQuoteId: uuid.nullable().openapi({ description: 'The quote a new round would replace; null for a first offer.' }),
    currency: CurrencySchema,
    language: DocumentLanguageSchema,
    pricesIncludeVat: z.boolean(),
    lines: z
      .array(z.object({ description: z.string().max(300), kind: z.enum(['GOODS', 'SERVICE']), quantity: Typed, unitPrice: Typed, discount: Typed.optional(), pricesIncludeVat: z.boolean().optional(), vatExempt: z.boolean().optional(), taxRateBasisPoints: z.number().int().min(0).max(10_000).optional() }).strict())
      .max(200),
    discount: Typed.optional(),
    notes: z.string().max(2000).optional(),
    validUntil: IsoDateSchema.optional(),
    customerOrderRef: z.string().max(40).optional(),
  })
  .strict()
  .openapi('QuoteDraftBody', { description: `MUT-2545: what a quote's form held when it was saved, finished or not. ${SINCE}` });

export const UpdateQuoteDraftSchema = z.object({ version: z.number().int().min(1), body: QuoteDraftBodySchema }).strict().openapi('UpdateQuoteDraftRequest');

const QuoteDraftItemSchema = z
  .object({
    id: uuid,
    customerId: uuid.nullable(),
    customerName: z.string().nullable(),
    title: z.string().openapi({ description: "The first line's words; empty while there are none." }),
    currency: z.string(),
    amount: z.string().nullable().openapi({ description: 'The total as it would be sent now; null while the lines are unfinished.' }),
    validUntil: IsoDateSchema.nullable(),
    replacesQuoteId: uuid.nullable(),
    round: z.number().int().openapi({ description: 'The round it would be sent as.' }),
    version: z.number().int(),
    updatedAt: z.string().datetime(),
  })
  .openapi('QuoteDraftItem');
export const QuoteDraftSchema = QuoteDraftItemSchema.extend({ body: QuoteDraftBodySchema }).openapi('QuoteDraft', { description: `MUT-2545: a quote not sent yet. ${SINCE}` });

const count = z.number().int();
export const QuotePlaceSchema = z
  .object({
    items: z.array(
      z
        .object({
          id: uuid.openapi({ description: 'The latest round (GET /v1/issued-documents/{id}).' }),
          displayNumber: z.string(),
          state: SentStateSchema,
          expired: z.boolean().openapi({ description: 'Past its valid-until date, whatever the state.' }),
          customerId: uuid.nullable(),
          customerName: z.string().nullable(),
          title: z.string(),
          currency: z.string(),
          amount: z.string(),
          date: IsoDateSchema,
          validUntil: IsoDateSchema,
          round: count,
        })
        .openapi('QuotePlaceItem'),
    ),
    drafts: z.array(QuoteDraftItemSchema).openapi({ description: 'With the first page only, and only to who may issue; empty for any state but draft.' }),
    nextCursor: z.string().nullable(),
    counts: z.object({ all: count, draft: count, with_customer: count, changes_asked: count, confirmed: count, closed: count }).openapi({ description: 'Numbers of quotes, never money, over the whole list under the filters but `state`.' }),
  })
  .openapi('QuotePlace', { description: `MUT-2545: the quotes page. ${SINCE}` });

export const QuoteRoundsSchema = z
  .object({
    state: SentStateSchema,
    latestId: uuid,
    items: z
      .array(
        z
          .object({
            id: uuid,
            displayNumber: z.string(),
            round: count,
            date: IsoDateSchema,
            sentAt: z.string().datetime(),
            currency: z.string(),
            amount: z.string(),
            difference: z.string().nullable().openapi({ description: 'Its total less the total of the round before, signed; null on round 1.' }),
            added: z.array(z.string()).openapi({ description: 'Lines the round before did not have, by their words.' }),
            removed: z.array(z.string()),
            requests: z.array(z.object({ note: z.string(), at: z.string().datetime() })).openapi({ description: 'What the customer asked to change on this round, oldest first. Empty while QUOTE_ACCEPT is off.' }),
            acceptance: QuoteAcceptanceSchema.nullable(),
          })
          .openapi('QuoteRound'),
      )
      .openapi({ description: 'Newest first.' }),
  })
  .openapi('QuoteRounds', { description: `MUT-2545: a quote's negotiation. ${SINCE}` });
