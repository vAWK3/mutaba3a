import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { addDays, todayIn } from '../dates.js';
import { ownedProfileOf } from '../personal-profile.js';
import { promptPolicy, promptView, resolvePrompt, type PROFILE_PROMPT_KEYS } from '../prompts/policy.js';
import type { LedgerStore, VatPeriodRecord } from '../repositories/ports.js';
import { currentPeriod, recordsDueDate } from '../reminders/periods.js';
import { REMINDERS_OFF, type ReminderServerSettings } from '../reminders/settings.js';
import { ErrorEnvelopeSchema, PeriodStatusResponseSchema, ProfileIdParamSchema } from '../schemas.js';
import { vatPackFor } from '../vat-periods/pack.js';
import type { VatPeriod } from '../vat-periods/types.js';
import type { z } from '@hono/zod-openapi';
import { rhythmView } from './reporting-rhythm.js';
import { effectiveKind } from './vat-periods.js';
import { latestVatDetailed } from '../vat-periods/detailed-report.js';

/**
 * MUT-603 (plan TD-3): the one read the phone schedules its reminders from and the portal draws its period card from.
 *
 *   GET /v1/profiles/{profileId}/period-status   owners and co-owners
 *
 * The current and the previous period of the profile's rhythm (bounds, the owner's due date, the state the sweep and
 * the accountant gave it), counts (never an amount), whether an accountant reads the profile, the profile's soft asks,
 * whether this phone (the person's most recently signed-in one) plans the person's reminders, and the operator's reminder defaults. A Personal
 * profile has no rhythm and no period block.
 */
export const PERIOD_STATUS_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/profiles/:profileId/period-status']);

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

type PeriodBlock = z.infer<typeof PeriodStatusResponseSchema>['period'];
type PeriodOut = NonNullable<NonNullable<PeriodBlock>['current']>;


/** MUT-1443: how far ahead the deposit reminders are planned. */
const CHEQUE_REMINDER_DAYS = 60;
export function periodStatusRoutes(options: { store: LedgerStore; reminders?: ReminderServerSettings; vatDetailed?: boolean }): OpenAPIHono<AppEnv> {
  const { store } = options;
  const settings = options.reminders ?? REMINDERS_OFF;
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/profiles/{profileId}/period-status',
      tags: ['Reminders'],
      summary: 'The profile’s reporting periods, what is left to file, and the reminder defaults (MUT-603)',
      description:
        'Counts only, never an amount or a client name. `period.previous.state` is null until the daily sweep records the period (VAT_PERIOD_REMINDERS). `schedulesReminders` is true only on the person’s most recently signed-in live phone session, so one phone plans the person’s system reminders. `reminderDefaults` is the operator’s (REMINDERS_ENABLED, REMINDER_DEFAULT_SLOT, REMINDER_CAP_PER_DAY/WEEK). Additive since 1.244.0-mut603.',
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: {
        200: { description: 'The status', content: { 'application/json': { schema: PeriodStatusResponseSchema } } },
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER'),
        404: errorResponse('No such profile for you'),
      },
    }),
    async (c) => {
      const { user, session } = c.get('identity');
      const organization = await ownedProfileOf(store, user.id, c.req.valid('param').profileId);
      const now = c.get('now')();
      const today = todayIn(organization.timezone, now);
      const personal = organization.profileType === 'PERSONAL';
      const [views, rhythm, grants, storedPrompts, unsorted, receipts, overdueClients, latestPhone] = await Promise.all([
        store.vatPeriods.viewsOf([organization.id]),
        store.vatPeriods.rhythmOf(organization.id),
        store.accountantGrants.listByOrganization(organization.id),
        store.reminders.profilePromptsOf(organization.id),
        store.reminders.unsortedCount(user.id),
        store.expenseReceipts.countByFilingStatus(organization.id),
        store.reminders.overdueCustomerCount(organization.id, today),
        session?.kind === 'device' ? store.reminders.latestDeviceSessionId(user.id, now) : Promise.resolve(null),
      ]);
      const view = views.get(organization.id) ?? { chosenKind: null, setBy: null, recordsDueDay: null, dealerType: null, country: null, latest: null };

      let period: PeriodBlock = null;
      const kind = personal ? 'NONE' : effectiveKind(view);
      if (kind !== 'NONE') {
        const periods = vatPackFor(view.country).vat.periods;
        const current = currentPeriod(kind, today, periods.latestEnded);
        const previous = periods.latestEnded(kind, today);
        const present = [current, previous].filter((p): p is VatPeriod => p !== null);
        const [counts, records] = await Promise.all([
          store.reminders.periodCounts(organization.id, present),
          Promise.all(present.map((p) => store.vatPeriods.recordOf(organization.id, p.key))),
        ]);
        const out = (p: VatPeriod | null): PeriodOut | null => {
          if (!p) return null;
          const i = present.indexOf(p);
          const record: VatPeriodRecord | null = records[i] ?? null;
          const count = counts[i]!;
          return {
            key: p.key,
            kind: p.kind,
            year: p.year,
            firstMonth: p.firstMonth,
            lastMonth: p.lastMonth,
            start: p.startDate,
            end: p.endDate,
            dueDate: recordsDueDate(p, view.recordsDueDay),
            state: record?.state ?? null,
            note: record?.note ?? null,
            askedCount: record?.askedCount ?? 0,
            missingCount: record?.missingCount ?? null,
            counts: { expenses: count.expenses, withReceipt: count.withReceipt, toFile: count.expenses - count.withReceipt + receipts.toReview + unsorted },
          };
        };
        period = { current: out(current), previous: out(previous) };
      }
      // MUT-1323: the latest ended period whose detailed VAT report the owner may download (the Sharing page's row).
      const vatDetailed = options.vatDetailed && kind !== 'NONE' ? latestVatDetailed({ organization, issuer: await store.issuing.getIssuer(organization.id), kind }, today) : null;

      const live = grants.filter((g) => g.status === 'ACTIVE' || (g.status === 'PENDING' && g.inviteExpiresAt.getTime() > now.getTime()));
      const accountant = live.some((g) => g.status === 'ACTIVE') ? 'active' : live.length > 0 ? 'pending' : 'none';
      const prompt = (key: (typeof PROFILE_PROMPT_KEYS)[number]) => promptView(resolvePrompt(storedPrompts, key), promptPolicy(key)!, now);

      return c.json(
        {
          profileId: organization.id,
          rhythm: personal ? null : rhythmView(rhythm, view),
          period,
          counts: { unsorted, receiptsToReview: receipts.toReview, overdueClients },
          countsAsOf: now.toISOString(),
          accountant: { state: accountant },
          prompts: { rhythm: prompt('rhythm'), inviteAccountant: prompt('inviteAccountant') },
          schedulesReminders: session !== null && session.kind === 'device' && latestPhone === session.id,
          reminderDefaults: { slot: settings.slot, caps: { ...settings.caps }, flags: { reminders: settings.enabled, dailyCheckin: settings.dailyCheckin } },
          // MUT-1443 AC 7: cheques in hand by deposit day, for the phone's reminder engine (MUT-601 caps).
          cheques: c.get('cheques') ? { toDeposit: await store.cheques.toDepositByDay(organization.id, today, addDays(today, CHEQUE_REMINDER_DAYS)) } : null,
          vatDetailed,
        } as const,
        200,
      );
    },
  );

  return app;
}
