import { z } from '@hono/zod-openapi';
import { ACCOUNT_GROUPS } from '../general-ledger/reader.js';
import { CARD_CODE_MAX, EXPORT_FORMATS, MOVEMENT_KINDS, TEMPLATES } from './card-map.js';

/** MUT-1164 (epic MUT-1162): the card map's shapes. A card code is the accountant's data: it travels only in these bodies. */
const NamesSchema = z.object({ ar: z.string(), en: z.string(), he: z.string() }).openapi('AccountNames');

export const CardMapRowSchema = z
  .object({
    key: z.string().openapi({ description: 'The journal reader’s account key: a general-ledger account code with books open, else the derived key (CASH, BANK, VATOUT, VATIN, EXPPAY, INC1800, EXP…, 0 for the generic customer, a customer’s own key).' }),
    names: NamesSchema,
    group: z.enum(ACCOUNT_GROUPS as [string, ...string[]]),
    cardCode: z.string().nullable().openapi({ description: 'The accountant’s card for this account; null = unmapped.' }),
  })
  .openapi('CardMapRow');

const MovementTypesSchema = z.object({ expense: z.string().nullable(), document: z.string().nullable(), creditNote: z.string().nullable() }).openapi('CardMapMovementTypes');

export const CardMapSchema = z
  .object({
    version: z.number().int().openapi({ description: 'The If-Match of the next PUT; 0 before the first save.' }),
    templateOverride: z.enum(TEMPLATES).nullable().openapi({ description: 'Set by the accountant; null = follow the business type.' }),
    template: z.enum(TEMPLATES).nullable().openapi({ description: 'The template in force: the override, else the business type’s (company DOUBLE; licensed, exempt and partnership ONE_SIDED); null when neither says.' }),
    movementTypes: MovementTypesSchema,
    accounts: z.array(CardMapRowSchema),
  })
  .openapi('CardMap');

const code = z.string().max(256).nullable();
export const CardMapPutSchema = z
  .object({
    cards: z.record(z.string().min(1).max(64), code).optional().openapi({ description: `Account key → card code (trimmed, at most ${CARD_CODE_MAX} characters; empty or null = unmapped). Keys left out keep their card.` }),
    templateOverride: z.enum(TEMPLATES).nullable().optional(),
    movementTypes: z.object({ expense: code.optional(), document: code.optional(), creditNote: code.optional() }).strict().optional().openapi({ description: 'The accountant’s own movement-type codes, per kind; a kind left out keeps its code.' }),
  })
  .strict()
  .openapi('CardMapPut');

export const MissingCardsQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'from is a date, YYYY-MM-DD').openapi({ example: '2026-11-01' }),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'to is a date, YYYY-MM-DD').openapi({ example: '2026-12-31' }),
  format: z.enum(Object.keys(EXPORT_FORMATS) as [string, ...string[]]).openapi({ description: 'The export format: what it needs beyond the cards (movein needs a movement type per kind of movement).' }),
});

export const MissingCardsSchema = z
  .object({
    from: z.string(),
    to: z.string(),
    format: z.string(),
    missing: z.array(z.string()).openapi({ description: 'Account keys the period’s journal lines use that have no card (sorted), then `MOVEMENT_TYPE:<expense|document|creditNote>` for a movement type the format needs and the period has no code for. Empty = ready.' }),
  })
  .openapi('MissingCards');

export { MOVEMENT_KINDS };
