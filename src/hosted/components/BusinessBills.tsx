import { useState } from 'react';
import { useLanguage, useT } from '../../lib/i18n/core';
import type { Language } from '../../lib/i18n/types';
import { ApiError, apiErrorReason, type BusinessBill, type BusinessPack } from '../api/client';
import { useChangePack, usePackPreview } from '../data/businessBillQueries';
import { usePaymentsClosed } from '../data/usePaymentsClosed';
import { formatDay } from '../format/dates';
import { billPageUrl, buyPlanUrl, trackBillOpened } from '../pages/profile/billPage';
import { Banner } from './billingParts';
import { formatMinor } from './billingText';
import { InPlaceConfirm } from './InPlaceConfirm';
import { MeterRow } from './MeterRow';
import { RowGroup, RowSwitch } from './YouRows';
import { useShownProfileName } from '../data/businessName';

/**
 * MUT-2630 / MUT-2634 (Basel, wireframe A): a card per business, with its plan, total, meters and pack
 * switches. The plan is bought and changed on the business's bill page; the packs are switched here.
 */
export function BusinessBills({ items }: { items: BusinessBill[] }) {
  return (
    <>
      {items.map((bill) => (
        <BusinessCard key={bill.profileId} bill={bill} />
      ))}
    </>
  );
}

const money = (minor: number, currency: string, language: Language) => formatMinor(minor, currency === 'USD' ? 'USD' : 'ILS', language);

/** The plan and the packs that are on, before VAT. */
function totalOf(bill: BusinessBill): number {
  return (bill.line?.amountMinor ?? 0) + bill.packs.reduce((sum, p) => sum + p.priceMinor * p.quantity, 0);
}

function BusinessCard({ bill }: { bill: BusinessBill }) {
  const shownProfile = useShownProfileName();
  const t = useT();
  const { language } = useLanguage();
  const { line } = bill;
  const closed = usePaymentsClosed();
  const total = line ? money(totalOf(bill), line.currency, language) : null;
  // MUT-2740: "+ VAT" only where the engine adds it for this payer's country, whatever the currency.
  const taxed = line !== undefined && line.totalMinor > line.amountMinor;
  return (
    <section className="hp-billing-status" aria-label={shownProfile(bill.profileId, bill.name)} data-testid={`business-bill-${bill.profileId}`}>
      <h3 className="hp-billing-headline">
        <bdi>{shownProfile(bill.profileId, bill.name)}</bdi>
      </h3>
      <p>
        {t(`hosted.plan.name.${bill.plan}`)}
        {bill.readOnly && ` · ${t('hosted.billing.gate.readOnlyTitle')}`}
      </p>
      {line && total && (
        <p>
          {t(line.interval === 'year' ? 'hosted.billing.business.aYear' : 'hosted.billing.business.aMonth', { price: taxed ? `${total} ${t('hosted.billing.plans.plusVat')}` : total })}
          {line.endsOn ? ` · ${t('hosted.billing.business.endsOn', { date: formatDay(line.endsOn, language) })}` : line.renewsOn ? ` · ${t('hosted.billing.business.renewsOn', { date: formatDay(line.renewsOn, language) })}` : ''}
        </p>
      )}
      {bill.meters.map(
        ({ meter, used, limit }) =>
          limit !== null &&
          limit > 0 && <MeterRow key={meter} testId={`meter-${meter}`} name={t(`hosted.billing.business.meter.${meter}`)} used={used} cap={limit} tone={used >= limit ? 'butter' : 'plain'} />,
      )}
      {bill.packs.length > 0 && <Packs bill={bill} />}
      {bill.billPage && (
        <p>
          <a className="hp-link-button" href={line ? billPageUrl(bill.profileId) : buyPlanUrl(bill.profileId, 'month')} onClick={trackBillOpened}>
            {t(closed ? 'hosted.billing.action.manage' : line ? 'hosted.billing.change.title' : 'hosted.billing.business.buy')}
          </a>
        </p>
      )}
    </section>
  );
}

/** The change a person asked for and hasn't confirmed: `quantity` is how many are on after it. */
interface Asked {
  pack: BusinessPack;
  quantity: number;
}

function Packs({ bill }: { bill: BusinessBill }) {
  const t = useT();
  const { language } = useLanguage();
  const [asked, setAsked] = useState<Asked | null>(null);
  const preview = usePackPreview(bill.profileId);
  const change = useChangePack(bill.profileId);
  // ADR-811: while payments are closed a pack is only taken off.
  const closed = usePaymentsClosed();
  const busy = preview.isPending || change.isPending;
  // More (or keeping one that was removed) is charged now, so it is previewed; fewer only needs saying when.
  const more = asked !== null && (asked.quantity > asked.pack.quantity || (asked.quantity > 0 && asked.pack.endsOn !== undefined));
  const ask = (pack: BusinessPack, quantity: number) => {
    change.reset();
    preview.reset();
    setAsked({ pack, quantity });
    if (quantity > pack.quantity || (quantity > 0 && pack.endsOn !== undefined)) preview.mutate({ pack: pack.pack, quantity });
  };
  const name = (pack: BusinessPack) => t(`hosted.billing.business.pack.${pack.pack}.name`);
  const subOf = (pack: BusinessPack) => {
    const price = money(pack.priceMinor, pack.currency, language);
    return [
      t(`hosted.billing.business.pack.${pack.pack}.adds`),
      t(pack.interval === 'year' ? 'hosted.billing.business.aYear' : 'hosted.billing.business.aMonth', { price }),
      pack.endsOn ? t('hosted.billing.business.endsOn', { date: formatDay(pack.endsOn, language) }) : null,
      pack.nextQuantity !== undefined ? t('hosted.billing.business.fromNextMonth', { count: String(pack.nextQuantity) }) : null,
    ]
      .filter(Boolean)
      .join(' · ');
  };
  // More is owed than was shown (MUT-2827): nothing was charged, and the new amount is asked about.
  const priceChanged = (e: Error | null) => e instanceof ApiError && apiErrorReason(e) === 'PRICE_CHANGED';
  const error = (priceChanged(change.error) ? null : change.error) ?? preview.error;
  const confirm = ({ pack, quantity }: Asked) =>
    change.mutate(
      { pack: pack.pack, quantity, carriedMinor: preview.data?.carriedMinor },
      { onSuccess: () => setAsked(null), onError: (e: Error) => { if (priceChanged(e)) preview.mutate({ pack: pack.pack, quantity }); } },
    );
  return (
    <>
      <h4>{t('hosted.billing.business.packs')}</h4>
      <RowGroup>
        {bill.packs.map((pack) => {
          const on = pack.quantity > 0 && pack.endsOn === undefined;
          return (
            <div key={pack.pack}>
              <RowSwitch
                label={pack.many && pack.quantity > 0 ? `${name(pack)} × ${pack.quantity}` : name(pack)}
                sub={subOf(pack)}
                on={on}
                busy={busy}
                inert={closed && !on}
                onToggle={() => ask(pack, on ? 0 : Math.max(1, pack.quantity))}
              />
              {pack.many && on && (
                <p>
                  {!closed && (
                    <button type="button" className="hp-link-button" disabled={busy} onClick={() => ask(pack, pack.quantity + 1)}>
                      {t('hosted.billing.business.addOne')}
                    </button>
                  )}
                  {pack.quantity > 1 && !closed && (
                    <button type="button" className="hp-link-button" disabled={busy} onClick={() => ask(pack, pack.quantity - 1)}>
                      {t('hosted.billing.business.removeOne')}
                    </button>
                  )}
                </p>
              )}
            </div>
          );
        })}
      </RowGroup>
      {asked && (!more || preview.data) && (
        <InPlaceConfirm
          variant={more ? 'primary' : 'danger'}
          message={
            more && preview.data
              ? t('hosted.billing.business.charge', {
                  now: money(preview.data.totalMinor, preview.data.currency, language),
                  next: money(preview.data.next.totalMinor, preview.data.currency, language),
                  date: formatDay(preview.data.next.on, language),
                })
              : t('hosted.billing.business.removeConfirm', { name: name(asked.pack) })
          }
          cancelLabel={t('common.cancel')}
          confirmLabel={t(more ? 'hosted.billing.business.add' : 'hosted.billing.business.remove')}
          busy={change.isPending}
          onCancel={() => setAsked(null)}
          onConfirm={() => confirm(asked)}
        />
      )}
      {error && <Banner tone="error" text={t(error instanceof ApiError && apiErrorReason(error) === 'PAYMENT_FAILED' ? 'hosted.billing.change.failure.declined' : 'hosted.billing.business.failed')} />}
    </>
  );
}
