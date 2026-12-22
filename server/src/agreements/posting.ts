import { PeriodClosed } from '../close/period.js';
import { dueDateFor, type IsoDate, type IsoMonth } from '../dates.js';
import type { AgreementRecord, JsonObject, LedgerStore, Organization } from '../repositories/ports.js';
import { chargeDate, chargeMonths } from '../retainers/schedule.js';
import { prorate } from '../retainers/proration.js';
import { effectiveEndMonth, termsFor, termsTimeline } from '../retainers/terms.js';
import { computeVat } from '../vat.js';
import { installmentDueDate, postingDateFor } from './compose.js';

/**
 * Lazy posting (brief §2.2): installments with a DATE trigger whose date has
 * arrived become receivables (and, since M8 D16, IMMEDIATE installments a
 * crash left unposted between create and post), and recurring retainers get
 * one charge per service month whose charge date has arrived. Runs at the start of every
 * read that renders agreements or receivables and on `POST /v1/retainers/
 * reconcile`; the store makes both operations idempotent, so running it
 * twice (or concurrently) can never double-post.
 *
 * MUT-1452: an item dated in a closed month is left unposted (the read goes on); reopening the month posts it on the
 * next read. A close posts what is due first (routes/month-close.ts), so only a back-dated plan can leave one.
 */
export interface PostingSummary {
  installmentsPosted: number;
  chargesCreated: number;
  today: IsoDate;
}

export interface PostingActor {
  // MUT-718: 'USER' is a person acting through Malafat (the delegated token); they write on the guarded store.
  actorType: 'API_KEY' | 'SYSTEM' | 'USER';
  actorId: string | null;
  requestId: string | null;
}

export async function postDueItems(store: LedgerStore, organization: Organization, today: IsoDate, now: Date, actor: PostingActor): Promise<PostingSummary> {
  let installmentsPosted = 0;
  let chargesCreated = 0;

  for (const installment of await store.agreements.listUnpostedDue(organization.id, today)) {
    const agreement = await store.agreements.getById(organization.id, installment.agreementId);
    if (!agreement) continue;
    const postingDate = postingDateFor(installment, agreement.agreementDate, today);
    // MUT-480 (E1): claim on the version listed; a line changed since is skipped now and billed on the next read.
    const result = await unlessClosed(store.agreements.postInstallment(organization.id, installment.id, { postingDate, dueDate: installmentDueDate(installment, agreement, postingDate), at: now, expectedVersion: installment.version }));
    if (result?.created) {
      installmentsPosted += 1;
      await audit(store, organization.id, actor, 'installment.posted', 'installment', installment.id, { agreementId: agreement.id, receivableId: result.receivable.id, trigger: installment.triggerType });
    }
  }

  for (const retainer of await store.agreements.listRetainers(organization.id)) {
    chargesCreated += await generateCharges(store, organization, retainer, today, now, actor);
  }

  return { installmentsPosted, chargesCreated, today };
}

export async function generateCharges(store: LedgerStore, organization: Organization, retainer: AgreementRecord, today: IsoDate, now: Date, actor: PostingActor): Promise<number> {
  if (!retainer.startMonth || !retainer.billingDay) return 0;
  const timeline = termsTimeline(retainer, await store.agreements.listVersions(organization.id, retainer.id));
  const months = chargeMonthsAcrossVersions(retainer, timeline, today);
  const existing = new Set((await store.agreements.listCharges(organization.id, retainer.id)).map((c) => c.serviceMonth));
  let created = 0;
  for (const month of months) {
    if (existing.has(month)) continue;
    const terms = termsFor(timeline, month);
    const date = chargeDate(month, terms.billingDay);
    // The cancellation month under PRORATE charges the days up to and including the cancellation date (M5 decision 4).
    const amountMinor = retainer.finalMonth === 'PRORATE' && retainer.cancelEffectiveDate && month === retainer.cancelEffectiveMonth ? prorate({ amountMinor: terms.monthlyAmountMinor, effectiveDate: retainer.cancelEffectiveDate }).amountMinor : terms.monthlyAmountMinor;
    const vat = computeVat({ amountMinor, pricingBasis: terms.pricingBasis, treatment: terms.vatTreatment, rateBasisPoints: terms.rateBasisPoints });
    const result = await unlessClosed(store.agreements.createPostedCharge(
      {
        organizationId: organization.id,
        agreementId: retainer.id,
        customerId: retainer.customerId,
        projectId: retainer.projectId,
        currency: retainer.currency,
        serviceMonth: month,
        chargeDate: date,
        amountMinor,
        netMinor: vat.netMinor,
        vatMinor: vat.vatMinor,
        grossMinor: vat.grossMinor,
        vatTreatment: terms.vatTreatment,
        rateBasisPoints: vat.rateBasisPoints,
        dueDate: dueDateFor(date, terms.paymentTerms),
        version: terms.version,
      },
      now,
    ));
    if (result?.created) {
      created += 1;
      await audit(store, organization.id, actor, 'retainer.charged', 'retainer_charge', result.charge.id, { agreementId: retainer.id, serviceMonth: month, receivableId: result.receivable.id, version: terms.version, ...(amountMinor !== terms.monthlyAmountMinor ? { prorated: true } : {}) });
    }
  }
  return created;
}

/** The write's result, or null when its date is in a closed month (MUT-1452). */
async function unlessClosed<T>(write: Promise<T>): Promise<T | null> {
  try {
    return await write;
  } catch (err) {
    if (err instanceof PeriodClosed) return null;
    throw err;
  }
}

/**
 * Service months chargeable today when the billing day may differ per version:
 * each month is tested against the billing day of the terms in force for it,
 * and the end month is the latest version's.
 */
export function chargeMonthsAcrossVersions(retainer: AgreementRecord, timeline: ReturnType<typeof termsTimeline>, today: IsoDate): IsoMonth[] {
  if (!retainer.startMonth) return [];
  const endMonth = effectiveEndMonth(timeline) ?? undefined;
  const months: IsoMonth[] = [];
  for (const month of chargeMonths({ startMonth: retainer.startMonth, billingDay: 1, endMonth, cancelEffectiveMonth: retainer.cancelEffectiveMonth ?? undefined, finalMonth: retainer.finalMonth ?? undefined, intervalMonths: retainer.intervalMonths }, today)) {
    const terms = termsFor(timeline, month);
    if (chargeDate(month, terms.billingDay) <= today) months.push(month);
  }
  return months;
}

async function audit(store: LedgerStore, organizationId: string, actor: PostingActor, action: string, entityType: string, entityId: string, metadata: JsonObject): Promise<void> {
  await store.audit.append({ organizationId, actorType: actor.actorType, actorId: actor.actorId, action, entityType, entityId, metadata, requestId: actor.requestId });
}
