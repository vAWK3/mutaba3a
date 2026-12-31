import { useRef } from 'react';
import './LandingPage.css';
import './LandingRefresh.css';
import { useLanguage, useT } from '../../lib/i18n';
import { useInView } from '../../hooks/useInView';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { useMetaDescription } from '../../hooks/useMetaDescription';
import { useLandingDoors } from './signupDoor';
import { usePlans } from './usePlans';
import { hostedPortalUrl } from '../../lib/goHosted';
import {
  LandingHeader,
  HeroSection,
  ChapterSection,
  PrivacyBand,
  GetItSection,
  PhoneSection,
  MalafatSection,
  FAQSection,
  LandingFooter,
  AccountantSection,
} from './components';
import { BooksCheckSection } from './components/BooksCheckSection';
import { ForwardSection } from './components/ForwardSection';
import { HomeAnswers, HomeCalculator, HomeToolsBand } from './site/HomeSections';
import { captureLandingEvent, useLandingAnalytics } from './analytics/landingAnalytics';
import { LandingScene } from './components/LandingScene';
import { PhoneCapture } from './components/PhoneCapture';
import { PricingSection } from './components/PricingSection';
import {
  ClientProfileMock,
  InvoiceDocMock,
  ProfileSwitcherMock,
  ReceiptScanMock,
  RecordPaymentMock,
} from './components/mocks';

/** At least the bar's height (≈60px wide, ≈68px on phones with 44px tap targets). */
const HERO_CTA_ROOT_MARGIN = '-72px 0px 0px 0px';

/**
 * One idea per chapter (MUT-75, brief L7). MUT-1668, share-first: the hero, then the share story (receipts shared
 * in, receipts by email, bank and card statements (MUT-2372), the Books check, invoices (only while the free Starter plan is on: MUT-736), the
 * accountant card), then the client page, recording a payment, many businesses, the plans and prices (MUT-365, once
 * GET /v1/plans answers), privacy said once, how to get it, the phone and the portal (MUT-173), Malafat (MUT-174),
 * the answers (MUT-2260: after the features) and the plan-aware FAQ. No "Soon" strip: nothing is announced before it is live.
 */
export function LandingPage() {
  const t = useT();
  const heroCtaRef = useRef<HTMLAnchorElement>(null);
  // The sticky bar covers the top of the viewport, so the hero's button counts as gone once it slides under the bar,
  // not once it leaves the screen; otherwise neither button is usable for a bar's height of scroll.
  // Unknown (no report yet, or no IntersectionObserver) reads as "on screen": the hero's button is the way in.
  const heroCtaGone = useInView(heroCtaRef, { rootMargin: HERO_CTA_ROOT_MARGIN }) === false;
  useDocumentTitle(t('landing.meta.title'));
  useMetaDescription(t('landing.meta.description'));
  useLandingAnalytics(() => captureLandingEvent('landing_page_viewed', { page_kind: 'home' }));
  // MUT-369: null (today's page) until the portal says signup is open; then every way in leads to /signup.
  // MUT-731: `starter` once the portal also says the free Starter plan is on.
  const { language } = useLanguage();
  const { signupUrl, starter, emailReceipts, booksCheck, newCurrencies } = useLandingDoors(language);
  // MUT-365: the plans and prices from GET /v1/plans; null (no section) until it answers well.
  const plans = usePlans();
  const portalUrl = hostedPortalUrl();

  return (
    <div className="landing-page">
      <a href="#main-content" className="landing-skip-link">
        {t('landing.skipToContent')}
      </a>
      <LandingHeader showCta={heroCtaGone} signupUrl={signupUrl} starter={starter} />
      <main id="main-content">
        <HeroSection ctaRef={heroCtaRef} signupUrl={signupUrl} starter={starter} visual={<HomeCalculator />} />
        <HomeToolsBand />
        <ChapterSection
          part="chapter-receipts"
          title={t('landing.chapters.receipts.title')}
          body={t('landing.chapters.receipts.body')}
          art={<LandingScene name="receipts" size={96} />}
          visual={
            <div className="landing-duo">
              <PhoneCapture id="receipt" />
              <ReceiptScanMock />
            </div>
          }
        />
        {/* MUT-1080: "Just forward.", only once the server opens receipts by email to every paid account (stage 3). */}
        {emailReceipts && <ForwardSection />}
        {/* MUT-2372: bank and card statements. No art: none is delivered for it. */}
        <ChapterSection
          part="chapter-statements"
          title={t('landing.chapters.statements.title')}
          body={t('landing.chapters.statements.body')}
        />
        {/* MUT-1064: the Books check block, only once the server publishes it (BOOKS_CHECK_PUBLIC). */}
        {booksCheck && <BooksCheckSection />}
        {starter && (
          <ChapterSection
            part="chapter-invoices"
            title={t('landing.chapters.invoices.title')}
            body={t('landing.chapters.invoices.body')}
            art={<LandingScene name="invoices" size={96} />}
            visual={
              <div className="landing-duo">
                <PhoneCapture id="invoice" />
                <InvoiceDocMock />
              </div>
            }
            flip
          />
        )}
        <AccountantSection />
        <ChapterSection
          part="chapter-clients"
          title={t('landing.chapters.clients.title')}
          body={t('landing.chapters.clients.body')}
          visual={<ClientProfileMock />}
        />
        <ChapterSection
          part="chapter-payment"
          title={t('landing.chapters.payment.title')}
          body={t('landing.chapters.payment.body', {
            action: t('transactions.partialPayment.recordPayment'),
          })}
          visual={<RecordPaymentMock />}
          flip
        />
        <ChapterSection
          part="chapter-cheques"
          title={t('landing.chapters.cheques.title')}
          body={t('landing.chapters.cheques.body')}
          art={<LandingScene name="cheques" size={96} />}
        />
        <ChapterSection
          part="chapter-businesses"
          title={t('landing.chapters.businesses.title')}
          body={t('landing.chapters.businesses.body')}
          visual={<ProfileSwitcherMock />}
        />
        {plans && portalUrl && <PricingSection plans={plans} portalUrl={portalUrl} signupUrl={signupUrl} />}
        <PrivacyBand />
        <GetItSection signupUrl={signupUrl} starter={starter} />
        <PhoneSection />
        <MalafatSection />
        {/* MUT-2260 (Basel's pick, 2026-12-19): the answers (one source, MUT-2254) close the page, after the features, pricing and platforms */}
        <HomeAnswers starter={starter} prices={plans !== null} />
        {/* MUT-2260 deviation: the plan-aware questions (free plan, signup) stay here until they move into the answers bank */}
        <FAQSection signupUrl={signupUrl} starter={starter} prices={plans !== null} newCurrencies={newCurrencies} />
      </main>
      <LandingFooter />
    </div>
  );
}
