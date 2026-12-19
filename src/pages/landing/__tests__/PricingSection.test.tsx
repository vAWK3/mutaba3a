import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { LanguageProvider } from '../../../lib/i18n';
import type { PublicPlan } from '../../../lib/pricing/plans';
import { PricingSection } from '../components/PricingSection';

/**
 * MUT-365: the landing's prices. Every amount comes from the served GET /v1/plans (no amount in page code); no VAT is
 * added or named except the one line; Yearly opens first and shows its saving against twelve months; the launch offer
 * shows with its date, first-year price and the price after; Solo is Recommended; a choice goes to /choose-plan.
 */
const PORTAL = 'https://portal.test';
const LIMITS = { businesses: 1, partners: 0, members: 0, documentsPerMonth: 50, scansPerMonth: 100 };
const LAUNCH = { id: 'launch-plans-2026', percentOff: 50, endsAt: '2027-02-21T21:59:00.000Z' };

function plans({ launch = true }: { launch?: boolean } = {}): PublicPlan[] {
  return [
    { plan: 'starter', limits: { ...LIMITS, documentsPerMonth: 3, scansPerMonth: 12 }, prices: null, launch: null },
    { plan: 'solo', limits: LIMITS, prices: { ILS: { month: 3900, year: 39000 }, USD: { month: 1200, year: 12000 } }, launch: launch ? { ...LAUNCH, firstYear: { ILS: 19500, USD: 6000 } } : null },
    { plan: 'business', limits: { ...LIMITS, businesses: 3, partners: 2, documentsPerMonth: 250, scansPerMonth: 500 }, prices: { ILS: { month: 8900, year: 89000 }, USD: { month: 2700, year: 27000 } }, launch: launch ? { ...LAUNCH, firstYear: { ILS: 44500, USD: 13500 } } : null },
    { plan: 'firm', limits: { businesses: 6, partners: 2, members: 5, documentsPerMonth: 1000, scansPerMonth: 2000 }, prices: { ILS: { month: 24900, year: 249000 }, USD: { month: 7500, year: 75000 } }, launch: launch ? { ...LAUNCH, firstYear: { ILS: 124500, USD: 37500 } } : null },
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
  it('opens on Yearly with the launch offer: the band, monthly × 12 struck, the first-year price, the saving and the price after', () => {
    renderPricing();
    expect(screen.getByRole('radio', { name: /Yearly/ })).toBeChecked();
    expect(section()).toHaveTextContent('50% off your first year');
    expect(section()).toHaveTextContent('until February 21, 2027');
    const solo = card('Solo');
    expect(within(solo).getByText('₪468').tagName).toBe('S');
    expect(solo).toHaveTextContent('₪195');
    expect(solo).toHaveTextContent('first year');
    expect(solo).toHaveTextContent('Save 58%');
    expect(solo).toHaveTextContent('Then ₪390 a year');
    expect(card('Firm')).toHaveTextContent('₪1,245');
  });

  it('without the launch offer, Yearly shows monthly × 12 struck, Save 16% and the yearly price', () => {
    renderPricing({ launch: false });
    expect(section()).not.toHaveTextContent('first year');
    const solo = card('Solo');
    expect(within(solo).getByText('₪468').tagName).toBe('S');
    expect(solo).toHaveTextContent('Save 16%');
    expect(solo).toHaveTextContent('₪390');
    expect(solo).toHaveTextContent('a year');
  });

  it('Monthly shows the monthly prices with no saving and no offer', () => {
    renderPricing();
    fireEvent.click(screen.getByRole('radio', { name: 'Monthly' }));
    const solo = card('Solo');
    expect(solo).toHaveTextContent('₪39');
    expect(solo).toHaveTextContent('a month');
    expect(solo).not.toHaveTextContent(/Save|₪468/);
    expect(section()).not.toHaveTextContent('off your first year');
  });

  it('opens in dollars outside Israel’s time zone, and the switch flips the currency', () => {
    renderPricing({ zone: 'Asia/Hebron', launch: false });
    expect(card('Solo')).toHaveTextContent('$120');
    fireEvent.click(screen.getByRole('radio', { name: '₪' }));
    expect(card('Solo')).toHaveTextContent('₪390');
  });

  it('shows Starter as free with its limits from the plans, and Solo as Recommended', () => {
    renderPricing();
    const starter = card('Starter');
    expect(starter).toHaveTextContent('Free');
    expect(starter).toHaveTextContent('1 business');
    expect(starter).toHaveTextContent('3 documents a month');
    expect(starter).toHaveTextContent('12 scans a month');
    expect(card('Solo')).toHaveTextContent('Recommended');
    expect(card('Business')).not.toHaveTextContent('Recommended');
    expect(card('Firm')).toHaveTextContent('5 team members');
  });

  it('says VAT only in the one line, the same everywhere', () => {
    renderPricing({ zone: 'Europe/London' });
    expect(screen.getByText('These prices do not include VAT')).toBeInTheDocument();
    expect((section().textContent ?? '').match(/VAT/g)).toHaveLength(1);
  });

  it('sends a choice to /choose-plan with the plan, period and language, and Starter to sign-up', () => {
    renderPricing();
    expect(within(card('Solo')).getByRole('link', { name: 'Choose Solo' })).toHaveAttribute('href', `${PORTAL}/choose-plan?plan=solo&period=year&lang=en&from=home&site_lang=en&ref_kind=direct`);
    fireEvent.click(screen.getByRole('radio', { name: 'Monthly' }));
    expect(within(card('Firm')).getByRole('link', { name: 'Choose Firm' })).toHaveAttribute('href', `${PORTAL}/choose-plan?plan=firm&period=month&lang=en&from=home&site_lang=en&ref_kind=direct`);
    expect(within(card('Starter')).getByRole('link', { name: 'Start free' })).toHaveAttribute('href', `${PORTAL}/signup?lang=en`);
  });

  it('shows the prices but no buttons while signup is closed', () => {
    renderPricing({ signupUrl: null });
    expect(card('Solo')).toHaveTextContent('₪195');
    expect(within(section()).queryByRole('link')).toBeNull();
  });

  it('reads right to left in Arabic, with Latin digits and Levantine month names', () => {
    renderPricing({ language: 'ar' });
    expect(section().closest('[dir="rtl"]') ?? document.documentElement.getAttribute('dir')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'برامج الاشتراك' })).toBeInTheDocument();
    expect(section()).toHaveTextContent('شباط');
    expect(section().textContent).not.toMatch(/[٠-٩]/);
    expect(card('مستقل')).toHaveTextContent('موصى به');
    expect(screen.getByText('هذه الأسعار لا تشمل ضريبة القيمة المضافة')).toBeInTheDocument();
  });
});
