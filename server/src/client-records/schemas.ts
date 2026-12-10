import { z } from '@hono/zod-openapi';
import { MAX_CLIENT_NUMBER, NUMBERING_CATEGORIES } from './numbering.js';

/** MUT-1407 (epic MUT-1400, ADR-474): the client record and numbering routes' bodies and answers. */
export const NumberingCategorySchema = z.enum(NUMBERING_CATEGORIES).openapi('NumberingCategory');

const NumberRangeSchema = z.object({ start: z.number().int().min(1).max(MAX_CLIENT_NUMBER), end: z.number().int().min(1).max(MAX_CLIENT_NUMBER) }).strict().openapi('NumberRange');

/** One range per category, always all six. */
export const NumberingRangesSchema = z.object(Object.fromEntries(NUMBERING_CATEGORIES.map((c) => [c, NumberRangeSchema])) as Record<(typeof NUMBERING_CATEGORIES)[number], typeof NumberRangeSchema>).openapi('NumberingRanges');

export const ClientNumberingSchema = z
  .object({
    ranges: NumberingRangesSchema.openapi({ description: 'The ranges in force: yours, else the default.' }),
    saved: z.boolean().openapi({ description: 'MUT-1631: the accountant has saved ranges (Edit or Keep), so the desk no longer offers them. Since 1.360.0-mut1631.' }),
    defaults: NumberingRangesSchema.openapi({ description: 'What every accountant starts with (the jurisdiction pack’s): companies 100s, licensed dealers 200s, exempt dealers 300s, partnerships 400s, nonprofits 500s, other 600s; 700 and above are free.' }),
  })
  .openapi('ClientNumbering');

export const UpdateClientNumberingRequestSchema = z
  .object({ ranges: NumberingRangesSchema.partial().refine((r) => Object.keys(r).length > 0, 'Name at least one category') })
  .strict()
  .openapi('UpdateClientNumberingRequest');

export const ClientNumberProposalSchema = z
  .object({
    category: NumberingCategorySchema.openapi({ description: 'The client’s category: its business type, OTHER while it has none.' }),
    proposed: z.number().int().nullable().openapi({ description: 'One past the highest number in use in the category’s range (the range start when none); null when the range is full.' }),
  })
  .openapi('ClientNumberProposal');

export const UpdateClientRecordRequestSchema = z
  .object({
    clientNumber: z.number().int().min(1).max(MAX_CLIENT_NUMBER).nullable().optional().openapi({ description: 'Your number for this client; unique among your clients. Null clears it; absent keeps it.' }),
    notes: z.string().max(2000).nullable().optional().openapi({ description: 'Your private notes (at most 2,000 characters). Null or empty clears them; absent keeps them.' }),
  })
  .strict()
  .openapi('UpdateClientRecordRequest');

export const ClientRecordSchema = z
  .object({
    clientNumber: z.number().int().nullable(),
    notes: z.string().nullable(),
    /** If-Match for PUT. 0 = nothing saved yet: send the PUT without If-Match. */
    version: z.number().int().min(0),
  })
  .openapi('ClientRecord');
