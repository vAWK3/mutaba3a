import { z } from '@hono/zod-openapi';
import { IntegrationProviderSchema } from '../../schemas.js';
import { ITEM_SOURCES } from './resolve.js';
import type { ProfileEntitlements } from './service.js';

const SINCE = 'Since 1.537.0-mut1751.';
const LimitsSchema = z.record(z.string(), z.number().nullable()).openapi({ description: 'By name (`max`, `employees`, …); null = no limit. Empty while the item is off, or has none.' });

export const EntitlementItemSchema = z
  .object({
    key: z.string().openapi({ example: 'hr.work_hours', description: '`mtb3a.*` this product’s own, `legal.*` Malafat’s, `hr.*` Mthool’s, `pos.*` Sondok’s, `docs.*` Makhzan’s (only Makhzan, the operator and a member see these).' }),
    on: z.boolean(),
    limits: LimitsSchema,
    sources: z
      .array(
        z.object({
          source: z.enum(ITEM_SOURCES).openapi({ description: 'PARTNER: a connected app switched it on (`provider`). MALAFAT, STRIPE, TRIAL, STARTER, OPERATOR: what covers the profile. EVERYONE: open to all.' }),
          provider: IntegrationProviderSchema.optional(),
          until: z.string().datetime().nullable().openapi({ description: 'When this source ends, if it is known to' }),
        }),
      )
      .openapi({ description: 'Everything that turns it on now; empty while off.' }),
  })
  .openapi('EntitlementItem');

export const ProfileEntitlementsSchema = z
  .object({
    profileId: z.string().uuid(),
    version: z.number().int().openapi({ description: 'Moves by one whenever an answer changes, for whatever reason. The `ETag` is this.' }),
    nextChangeAt: z.string().datetime().nullable().openapi({ description: 'When an answer changes by itself next (a trial or a period ends, an item runs out): read again then. Null: nothing known.' }),
    items: z.array(EntitlementItemSchema).openapi({ description: 'The whole catalog. A key that is not here grants nothing.' }),
  })
  .openapi('ProfileEntitlements', { description: SINCE });

export const serializeEntitlements = (e: ProfileEntitlements) => ({ profileId: e.profileId, version: e.version, nextChangeAt: e.nextChangeAt?.toISOString() ?? null, items: e.items.map((i) => ({ ...i, limits: { ...i.limits } })) });
export const entitlementsEtag = (e: Pick<ProfileEntitlements, 'version'>) => `W/"${e.version}"`;
