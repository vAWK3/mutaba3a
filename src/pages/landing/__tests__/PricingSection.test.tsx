import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { LanguageProvider } from '../../../lib/i18n';
import type { PublicPlan } from '../../../lib/pricing/plans';
import { PricingSection } from '../components/PricingSection';

/**
 * MUT-365: the landing's prices. Every amount comes from the served GET /v1/plans (no amount in page code); no VAT is
 * added or named except the one line; Yearly opens first and shows its saving against twelve months; the launch offer
 * shows with its date, first-year price and the price after; the paid plan is Pro, per business; a choice goes to /choose-plan. MUT-2630: Starter and Pro only.
 */
const PORTAL = 'https://portal.test';
const LIMITS = { businesses: 1, partners: 1, members: 3, documentsPerMonth: 100, scansPerMonth: 200, aiReadsPerMonth: 200, emailReceiptsPerMonth: 100, accountantMessagesPerMonth: 300 };
const LAUNCH = { id: 'launch-plans-2026', percentOff: 50, endsAt: '2027-02-21T21:59:00.000Z' };

function plans({ launch = true }: { launch?: boolean } = {}): PublicPlan[] {
  return [
    { plan: 'starter', limits: { ...LIMITS, partners: 0, members: 0, documentsPerMonth: 3, scansPerMonth: 12 }, prices: null, launch: null },
    { plan: 'solo', limits: LIMITS, prices: { ILS: { month: 3900, year: 42900 }, USD: { month: 1200, year: 13200 } }, launch: launch ? { ...LAUNCH, firstYear: { ILS: 21450, USD: 6600 } } : null },
  ];
}

function renderPricing({ language = 'en', zone = 'Asia/Jerusalem', launch = true, signupUrl = `${PORTAL}/signup?lang=en` as string | null } = {}) {
  localStorage.setItem('mutaba3a-language', language);
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: zone } as Intl.ResolvedDateTimeFormatOptions);
  return render(
    <LanguageProvider>
      <PricingSection plans={plans({ launch })} portalUrl={PORTAL} signupUrl={signupUrl} />
    </LanguageProvider>,
  );
}

const card = (name: string) => screen.getByRole('heading', { name }).closest('article') as HTMLElement;
const section = () => document.querySelector('[data-part="pricing"]') as HTMLElement;

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('PricingSection', () => {
  it('lists only Starter and Pro', () => {
    renderPricing();
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Starter', 'Pro']);
    expect(section()).not.toHaveTextContent(/Business plan|Firm|Solo|trial/);
  });

  it('opens on Yearly with the launch offer: the first-year price and the price after', () => {
    renderPricing();
    expect(screen.getByRole('radio', { name: 'Yearly' })).toBeChecked();
    expect(section()).toHaveTextContent('50% off your first year');
    expect(card('Pro')).toHaveTextContent('₪214.50');
    expect(card('Pro')).toHaveTextContent('Then ₪429 a year');
  });

  it('without the offer, Yearly shows ₪429 a year and that one month is free', () => {
    renderPricing({ launch: false });
    const pro = card('Pro');
    expect(pro).toHaveTextContent('Per business');
    expect(pro).toHaveTextContent('₪429');
    expect(pro).toHaveTextContent('₪39 a month · one month free yearly');
  });

  it('Monthly shows ₪39 a month and no offer', () => {
    renderPricing();
    fireEvent.click(screen.getByRole('radio', { name: 'Monthly' }));
    expect(card('Pro')).toHaveTextContent('₪39');
    expect(card('Pro')).not.toHaveTextContent('one month free');
    expect(section()).not.toHaveTextContent('off your first year');
  });

  it('opens in dollars outside Israel’s time zone, and the switch flips the currency', () => {
    renderPricing({ zone: 'Asia/Hebron', launch: false });
    expect(card('Pro')).toHaveTextContent('$132');
    fireEvent.click(screen.getByRole('radio', { name: '₪' }));
    expect(card('Pro')).toHaveTextContent('₪429');
  });

  it('shows the free Starter and Pro’s monthly limits', () => {
    renderPricing();
    const starter = card('Starter');
    for (const line of ['Free', 'One business per owner', '3 documents a month', '12 scans a month']) expect(starter).toHaveTextContent(line);
    for (const line of ['100 documents a month', '200 receipts filed', '200 AI reads', '100 receipts by email', '300 accountant messages', 'Accountant free']) expect(card('Pro')).toHaveTextContent(line);
    expect(card('Pro')).not.toHaveTextContent(/partner|staff/);
    expect(section()).toHaveTextContent('Personal is free, always');
  });

  it('says VAT only in the one line', () => {
    renderPricing({ zone: 'Europe/London' });
    expect(section()).toHaveTextContent('These prices do not include VAT');
    expect((section().textContent ?? '').match(/VAT/g)).toHaveLength(1);
  });

  it('sends a choice to /choose-plan with the plan, period and language, and Starter to sign-up', () => {
    renderPricing();
    expect(within(card('Pro')).getByRole('link', { name: 'Choose Pro' })).toHaveAttribute('href', `${PORTAL}/choose-plan?plan=solo&period=year&lang=en&from=home&site_lang=en&ref_kind=direct`);
    expect(within(card('Starter')).getByRole('link', { name: 'Start free' })).toHaveAttribute('href', `${PORTAL}/signup?lang=en`);
  });

  it('shows the prices but no buttons while signup is closed', () => {
    renderPricing({ signupUrl: null });
    expect(card('Pro')).toHaveTextContent('₪214.50');
    expect(within(section()).queryByRole('link')).toBeNull();
  });

  it('reads in Arabic with Latin digits and Levantine month names', () => {
    renderPricing({ language: 'ar' });
    expect(screen.getByRole('heading', { name: 'برامج الاشتراك' })).toBeInTheDocument();
    expect(section()).toHaveTextContent('شباط');
    expect(section().textContent).not.toMatch(/[٠-٩]|باقة/);
    expect(card('احترافي')).toHaveTextContent('لكل مصلحة');
  });
});
