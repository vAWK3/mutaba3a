import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { ownedProfileOf } from '../personal-profile.js';
import type { LedgerStore, VatClientView, VatRhythm } from '../repositories/ports.js';
import { DEFAULT_RECORDS_DUE_DAY } from '../reminders/periods.js';
import { ErrorEnvelopeSchema, ProfileIdParamSchema, ReportingRhythmSchema, SetReportingRhythmRequestSchema } from '../schemas.js';
import type { z } from '@hono/zod-openapi';
import { effectiveKind } from './vat-periods.js';

/**
 * MUT-603 (ADR-382): the owner says how often their accountant wants the records, in plain words (Basel, 2026-11-14:
 * no tax-law terms). Stored on MUT-782's `vat_period_settings` row, not a column of its own: one rhythm per profile,
 * whoever set it. The accountant's choice wins (PUT /v1/clients/{profileId}/vat-period): while it stands this answers
 * 409 CONFLICT, details.reason SET_BY_ACCOUNTANT, and the apps show it read-only.
 *
 *   PUT /v1/profiles/{profileId}/reporting-rhythm   owners and co-owners of a Business profile
 *
 * The owner reads it back on GET /v1/profiles/{profileId}/period-status; an accountant on GET /v1/clients/vat-periods.
 */
export const REPORTING_RHYTHM_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['PUT /v1/profiles/:profileId/reporting-rhythm']);

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

type Rhythm = z.infer<typeof ReportingRhythmSchema>;

/** The rhythm as the owner's apps read it. */
export function rhythmView(rhythm: VatRhythm | null, view: Pick<VatClientView, 'chosenKind' | 'dealerType' | 'country'>): Rhythm {
  const kind = rhythm === null ? null : rhythm.setBy === 'OWNER_UNSURE' ? 'UNSURE' : rhythm.kind === 'NONE' ? null : rhythm.kind;
  return { kind, setBy: rhythm?.setBy ?? null, recordsDueDay: rhythm?.recordsDueDay ?? DEFAULT_RECORDS_DUE_DAY, effectiveKind: effectiveKind(view), editable: rhythm?.setBy !== 'ACCOUNTANT' };
}

export function reportingRhythmRoutes(options: { store: LedgerStore }): OpenAPIHono<AppEnv> {
  const { store } = options;
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/profiles/{profileId}/reporting-rhythm',
      tags: ['Reminders'],
      summary: 'Say how often your accountant wants your records (MUT-603)',
      description:
        'MONTHLY, BIMONTHLY (Jan–Feb, Mar–Apr, …), YEARLY (the calendar year) or UNSURE. `recordsDueDay` is the day of the month after a period when the records are due (1..28, default 15; a yearly period has no due day). Applies from the next period that ends. With no accountant on MTB3A, the daily sweep records each period that ends without mailing anyone (VAT_PERIOD_REMINDERS on). Business profiles only. Additive since 1.243.0-mut603.',
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema, body: { required: true, content: { 'application/json': { schema: SetReportingRhythmRequestSchema } } } },
      responses: {
        200: { description: 'The rhythm now', content: { 'application/json': { schema: ReportingRhythmSchema } } },
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER'),
        404: errorResponse('No such profile for you'),
        409: errorResponse('CONFLICT: details.reason SET_BY_ACCOUNTANT (the accountant chose it) or PERSONAL_PROFILE'),
        422: errorResponse('Validation failed'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const organization = await ownedProfileOf(store, user.id, c.req.valid('param').profileId);
      if (organization.profileType === 'PERSONAL') throw new ApiError('CONFLICT', 'A Personal profile has no reporting rhythm', { reason: 'PERSONAL_PROFILE' });
      const body = c.req.valid('json');
      const current = await store.vatPeriods.rhythmOf(organization.id);
      if (current?.setBy === 'ACCOUNTANT') throw new ApiError('CONFLICT', 'Your accountant set this rhythm', { reason: 'SET_BY_ACCOUNTANT' });
      const unsure = body.kind === 'UNSURE';
      const kind = body.kind === 'UNSURE' ? 'NONE' : body.kind;
      const recordsDueDay = body.recordsDueDay ?? current?.recordsDueDay ?? null;
      const result = await store.vatPeriods.setOwnerRhythm({
        organizationId: organization.id,
        kind,
        setBy: unsure ? 'OWNER_UNSURE' : 'OWNER',
        recordsDueDay,
        userId: user.id,
        at: c.get('now')(),
        audit: [{ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'vat_period.rhythm_set', entityType: 'vat_period', entityId: null, metadata: { kind: body.kind, recordsDueDay: recordsDueDay ?? DEFAULT_RECORDS_DUE_DAY }, requestId: c.get('requestId') }],
      });
      if (result === 'set_by_accountant') throw new ApiError('CONFLICT', 'Your accountant set this rhythm', { reason: 'SET_BY_ACCOUNTANT' });
      const view = (await store.vatPeriods.viewsOf([organization.id])).get(organization.id)!;
      return c.json(rhythmView(await store.vatPeriods.rhythmOf(organization.id), view), 200);
    },
  );

  return app;
}
