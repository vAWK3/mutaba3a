import { z } from '@hono/zod-openapi';
import { SUPPORTED_CURRENCIES } from '../../money.js';
import { IntegrationProviderSchema, IsoDateSchema } from '../../schemas.js';
import { ENTRY_KINDS } from '../journal.js';
import { EVENT_TYPES, PARTNER_EVENT_KINDS, RESERVED_EVENT_TYPES } from './types.js';

/** MUT-1290 (ADR-565 d3): what a partner app sends and reads back. */
const SCHEMA_NAMES = { 'pos.daily_close': 'LedgerEventPosDailyClose', 'pos.cash_over_short': 'LedgerEventPosCashOverShort', 'card.settlement': 'LedgerEventCardSettlement', 'payroll.run_summary': 'LedgerEventPayrollRunSummary' } as const satisfies Record<keyof typeof EVENT_TYPES, string>;

/** `x-ledger-event-types` in openapi.yaml: each type's payload, by schema version. */
export const LEDGER_EVENT_TYPE_CONTRACT = {
  ...Object.fromEntries(PARTNER_EVENT_KINDS.map((type) => [type, { schemaVersions: { 1: { $ref: `#/components/schemas/${SCHEMA_NAMES[type]}` } } }])),
  ...Object.fromEntries(RESERVED_EVENT_TYPES.map((type) => [type, { reserved: true }])),
};
export const LEDGER_EVENT_PAYLOADS = PARTNER_EVENT_KINDS.map((type) => [SCHEMA_NAMES[type], EVENT_TYPES[type].schema] as const);

const key = z.string().trim().min(1).max(64);
export const LedgerEventInputSchema = z
  .object({
    type: z.enum([...PARTNER_EVENT_KINDS, ...RESERVED_EVENT_TYPES]).openapi({ description: `Its payload: \`x-ledger-event-types\`. ${RESERVED_EVENT_TYPES.join(' and ')} are refused for now (422 EVENT_TYPE_NOT_ENABLED).` }),
    schemaVersion: z.literal(1),
    occurredOn: IsoDateSchema.openapi({ description: 'The day it belongs to in the books, in the profile’s timezone.' }),
    currency: z.enum(SUPPORTED_CURRENCIES),
    reference: z
      .object({
        externalId: z.string().regex(/^[A-Za-z0-9_.:/#-]{1,80}$/).openapi({ description: 'The app’s own number for it, such as the Z number.' }),
        label: z.string().trim().min(1).max(120).optional().openapi({ description: 'What the accountant reads beside the entry. Never a person’s name; refused on payroll.run_summary.' }),
      })
      .strict(),
    dimensions: z.object({ branchKey: key.optional(), deviceKey: key.optional() }).strict().optional(),
    supersedes: z.string().min(8).max(128).optional().openapi({ description: 'The event id this one corrects: of the same type, and not corrected before. The earlier entry is reversed when this one posts.' }),
    payload: z.record(z.string(), z.unknown()).openapi({ description: 'The type’s own fields. Amounts are whole numbers of the currency’s minor units.' }),
  })
  .strict()
  .openapi('LedgerEventInput');

export const LedgerEventReceivedSchema = z
  .object({
    id: z.string().uuid().openapi({ description: 'MTB3A’s id of the event: `entityId` in the change feed.' }),
    eventId: z.string(),
    status: z.enum(['posted', 'held']),
    entryNumber: z.number().int().nullable().openapi({ description: 'The journal entry’s number within its year; null while held, and when the event moved no account.' }),
    entryDate: z.string().nullable(),
    reason: z.enum(['UNMAPPED_ROLE']).nullable().openapi({ description: 'Why it is held: the accountant has not said where these amounts post. It posts by itself once they do.' }),
    roles: z.array(z.string()).openapi({ description: 'What is not mapped yet, as PROVIDER:type:role.' }),
  })
  .openapi('LedgerEventReceived');

export const LedgerEventStatusSchema = LedgerEventReceivedSchema.extend({
  status: z.enum(['posted', 'held', 'reversed']).openapi({ description: 'reversed: a later event corrected it.' }),
  type: z.enum(PARTNER_EVENT_KINDS),
  occurredOn: z.string(),
  version: z.number().int().openapi({ description: 'Moves with every status change; the change feed carries it.' }),
  receivedAt: z.string().datetime(),
  entries: z
    .array(
      z
        .object({
          number: z.number().int(),
          entryDate: z.string(),
          kind: z.enum(ENTRY_KINDS).openapi({ description: 'PARTNER: the event’s own entry. REVERSAL: what undid it once a later event corrected it.' }),
          lines: z.array(z.object({ accountId: z.string().uuid(), debit: z.string().nullable(), credit: z.string().nullable() }).openapi('LedgerEventEntryLine')),
        })
        .openapi('LedgerEventEntry'),
    )
    .optional()
    .openapi({ description: 'In the books’ home currency. Only for a credential that holds `ledger:read` (MUT-2406).' }),
}).openapi('LedgerEventStatus');

export const LedgerHeldEventListSchema = z
  .object({
    items: z.array(
      z
        .object({
          id: z.string().uuid(),
          provider: IntegrationProviderSchema,
          type: z.enum(PARTNER_EVENT_KINDS),
          occurredOn: z.string(),
          reference: z.object({ externalId: z.string(), label: z.string().nullable() }),
          roles: z.array(z.string()).openapi({ description: 'The PARTNER_EVENT mapping keys to set.' }),
          receivedAt: z.string().datetime(),
        })
        .openapi('LedgerHeldEvent'),
    ),
  })
  .openapi('LedgerHeldEventList');
