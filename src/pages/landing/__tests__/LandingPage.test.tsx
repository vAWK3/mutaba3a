import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, within, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { LanguageProvider } from '../../../lib/i18n';
import { ThemeProvider } from '../../../lib/theme';
import { LandingPage } from '../LandingPage';
import { malafatUrl } from '../../../content/malafatLinks';
import { FakeIntersectionObserver, installFakeIntersectionObserver } from '../../../test/intersectionObserver';
import { resetSignupDoorForTests } from '../signupDoor';
import { resetPlansForTests } from '../usePlans';

// The store config, swapped per case through a getter so every reassignment is seen
const apps = vi.hoisted(() => ({
  links: {
    ios: { available: true, url: null as string | null },
    android: { available: false, url: null as string | null },
  },
}));

vi.mock('../../../content/download-config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../content/download-config')>()),
  get MOBILE_APP_LINKS() {
    return apps.links;
  },
}));

function renderLanding(language: 'en' | 'ar') {
  localStorage.setItem('mutaba3a-language', language);
  return render(
    <ThemeProvider>
      <LanguageProvider>
        <LandingPage />
      </LanguageProvider>
    </ThemeProvider>
  );
}

function part(name: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`main [data-part="${name}"]`);
  if (!el) throw new Error(`missing part ${name}`);
  return el;
}

/**
 * Claims the landing's sections must never make: reports or analytics the portal
 * doesn't have, a sync or automation the capture doesn't do. Arabic is matched with
 * its diacritics stripped, so a fatha or shadda can't slip a word past it.
 */
const BANNED_CLAIMS_EN =
  /report|analytic|dashboard|statistic|chart|\/month|per month|checkout|\b(sync\w*|auto(mat\w*|-\w+)|seamless\w*|instant\w*|real[- ]?time)\b/i;
const BANNED_CLAIMS_AR = /تقرير|تقارير|تحليل|إحصا|رسوم بيانية|زامن|تلقائ|آليا|فوري|لحظي/;
/** MUT-25's still-in-progress "shared money core": the Malafat band must not describe Mutaba3a as part of Malafat. */
const MONEY_CORE_EN = /\b(module|core|engine)\b|inside malafat|within malafat|part of malafat|built into|embedded|integrat\w* into/i;
const MONEY_CORE_AR = /داخل|ضمن|جزء من|مدمج|وحدة|نواة|محر?ك/;

/** Arabic without its harakat, shadda and tatweel. */
function bare(text: string): string {
  return text.replace(/[ً-ْـ]/g, '');
}

/** A part's own words, without any decorative mock (sample amounts are not prices). */
function partCopy(name: string): string {
  const section = part(name).cloneNode(true) as HTMLElement;
  section.querySelectorAll('[data-part="devices-mock"]').forEach((el) => el.remove());
  return section.textContent ?? '';
}

beforeEach(() => {
  localStorage.clear();
  apps.links = { ios: { available: true, url: null }, android: { available: false, url: null } };
  // One doors question per page load (MUT-369): each test is a fresh page
  resetSignupDoorForTests();
  resetPlansForTests();
});

function pageParts(): (string | null)[] {
  return Array.from(document.querySelectorAll('main > [data-part]')).map((el) => el.getAttribute('data-part'));
}

describe('LandingPage structure', () => {
  it('renders the parts in order (MUT-2260: the tools band after the hero, the answers after the features, pricing and platforms), then the footer', () => {
    renderLanding('en');
    expect(pageParts()).toEqual([
      'hero',
      'tools',
      'chapter-receipts',
      'chapter-statements',
      'chapter-accountant',
      'chapter-clients',
      'chapter-payment',
      'chapter-cheques',
      'chapter-businesses',
      'privacy',
      'get-it',
      'phone',
      'malafat',
      'answers',
      'faq',
    ]);
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
  });

  it('leads with the two-beat headline', () => {
    renderLanding('en');
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1).toHaveTextContent("Share a receipt. It's filed.");
  });

  it('gives each chapter its own heading', () => {
    renderLanding('en');
    expect(within(part('chapter-clients')).getByRole('heading', { level: 2 })).toHaveTextContent(
      'Every client on one page.'
    );
    expect(within(part('chapter-payment')).getByRole('heading', { level: 2 })).toHaveTextContent(
      'Received? Two taps.'
    );
    expect(within(part('chapter-cheques')).getByRole('heading', { level: 2 })).toHaveTextContent(
      'Every cheque, to the end.'
    );
    expect(part('chapter-cheques').querySelector('.landing-chapter-visual')).toBeNull();
    expect(part('chapter-cheques').querySelector('[data-scene="cheques"] svg')).not.toBeNull();
    expect(
      within(part('chapter-businesses')).getByRole('heading', { level: 2 })
    ).toHaveTextContent('Every business you run.');
  });
});

describe('LandingPage honesty', () => {
  // Scoped to <main>: the page body, not the footer.
  it('makes no desktop-app or local-storage claim the hosted-only product cannot keep (EN)', () => {
    renderLanding('en');
    const text = document.querySelector('main')?.textContent ?? '';
    expect(text).not.toMatch(/\bBuy\b/);
    expect(text).not.toMatch(/Universal/i);
    expect(text).not.toMatch(/Intel/i);
    expect(text).not.toMatch(/download for (mac|windows)/i);
    expect(text).not.toMatch(/stored on your device/i);
  });

  it('makes the same claim in Arabic', () => {
    renderLanding('ar');
    const text = document.querySelector('main')?.textContent ?? '';
    expect(text).not.toMatch(/شراء|اشترِ|اشتر /);
  });

  it('puts the live statement and supplier bills in their chapter and the FAQ (MUT-1046)', () => {
    renderLanding('en');
    expect(part('chapter-clients')).toHaveTextContent('and a statement to send.');
    fireEvent.click(screen.getByRole('button', { name: 'Can I track what I owe my suppliers?' }));
    expect(part('faq')).toHaveTextContent('Supplier bills show what is due, and you record each payment.');
  });

  it('says in the meta description what sharing does and who sees it, in the page language (MUT-1668)', () => {
    renderLanding('en');
    expect(document.head.querySelector('meta[name="description"]')).toHaveAttribute('content', expect.stringContaining('Share a receipt from any app'));
    cleanup();
    renderLanding('ar');
    expect(document.head.querySelector('meta[name="description"]')).toHaveAttribute('content', expect.stringContaining('شارك الإيصال من أي تطبيق'));
  });

  it('says plans are by offer, and points to requesting an account', () => {
    renderLanding('en');
    expect(part('faq')).toHaveTextContent('Is there a free plan?');
    fireEvent.click(screen.getByRole('button', { name: 'Is there a free plan?' }));
    expect(part('faq')).toHaveTextContent("Plans are by offer: request an account and we'll reply with one");
  });
});

describe('LandingPage Get it (hosted-only)', () => {
  it('leads with a request-account form, not a download', () => {
    renderLanding('en');
    const getIt = part('get-it');
    expect(within(getIt).getByRole('heading', { name: 'Request an account' })).toBeInTheDocument();
    expect(within(getIt).getByRole('form')).toBeInTheDocument();
  });

  it('puts the request form before sign-in and the apps, so focus order follows the page', () => {
    vi.stubGlobal('__PORTAL_URL__', 'https://portal.test');
    renderLanding('en');
    const getIt = part('get-it');
    const request = getIt.querySelector('[data-part="get-it-request"]')!;
    const options = getIt.querySelector('.landing-get-it-options')!;
    expect(request.compareDocumentPosition(options) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it('offers sign-in only when the build set a portal URL', () => {
    vi.stubGlobal('__PORTAL_URL__', 'https://portal.test');
    renderLanding('en');
    const signIn = within(part('get-it')).getByRole('link', { name: /^Already have an account\? Sign in/ });
    expect(signIn).toHaveAttribute('href', 'https://portal.test');
    vi.unstubAllGlobals();
  });

  it('offers both phone apps once their store links are configured', () => {
    apps.links = {
      ios: { available: true, url: 'https://apps.apple.com/app/id1' },
      android: { available: true, url: 'https://play.google.com/store/apps/details?id=com.barmajiyat.mutaba3a' },
    };
    renderLanding('en');
    const getIt = part('get-it');
    expect(within(getIt).getByRole('link', { name: /App Store/i })).toHaveAttribute(
      'href',
      expect.stringContaining('apps.apple.com'),
    );
    expect(within(getIt).getByRole('link', { name: /Google Play/i })).toHaveAttribute(
      'href',
      expect.stringContaining('play.google.com'),
    );
  });

  it('reads the same in Arabic', () => {
    renderLanding('ar');
    const getIt = part('get-it');
    expect(within(getIt).getByRole('heading', { name: 'اطلب حسابًا' })).toBeInTheDocument();
  });
});

describe('LandingPage phone and portal (MUT-173)', () => {
  const stores = () => within(part('phone')).getByRole('list', { name: 'Phone apps' });

  it('says the phone logs and the portal follows, on one account', () => {
    renderLanding('en');
    const section = part('phone');
    expect(within(section).getByRole('heading', { level: 2 })).toHaveTextContent(
      'Share from any app.',
    );
    expect(section).toHaveTextContent('One account for both.');
    expect(within(section).queryByRole('link', { name: 'Request an account' })).toBeNull();
  });

  it('links a store once its URL is configured, in a new tab', () => {
    apps.links = {
      ios: { available: true, url: 'https://apps.apple.com/app/id1' },
      android: { available: true, url: 'https://play.google.com/store/apps/details?id=com.barmajiyat.mutaba3a' },
    };
    renderLanding('en');
    const ios = within(stores()).getByRole('link', { name: 'App Store' });
    // The landing's campaign rides along, so the store consoles can attribute installs (MUT-154)
    expect(ios).toHaveAttribute('href', 'https://apps.apple.com/app/id1?ct=mutaba3a-landing');
    expect(ios).toHaveAttribute('target', '_blank');
    expect(ios.getAttribute('rel')).toContain('noopener');
    expect(within(stores()).getByRole('link', { name: 'Google Play' })).toHaveAttribute(
      'href',
      'https://play.google.com/store/apps/details?id=com.barmajiyat.mutaba3a&referrer=utm_source%3Dsite%26utm_medium%3Dhome%26utm_campaign%3Dmutaba3a-landing',
    );
    expect(within(stores()).getAllByRole('link')).toHaveLength(2);
    expect(stores().textContent).not.toMatch(/coming soon/);
  });

  it('names an available app without a link while no store URL is set, never a dead link', () => {
    renderLanding('en');
    const list = stores();
    expect(list).toHaveTextContent('iPhone with your account');
    expect(within(list).queryAllByRole('link')).toHaveLength(0);
    expect(list.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(2);
  });

  it('never links a placeholder that is not an https URL, nor an app that is not available', () => {
    apps.links = { ios: { available: true, url: 'TBD' }, android: { available: false, url: 'https://play.google.com/x' } };
    renderLanding('en');
    const list = stores();
    expect(within(list).queryAllByRole('link')).toHaveLength(0);
    expect(list).toHaveTextContent('iPhone with your account');
    expect(list).toHaveTextContent('Android coming soon');
  });

  it('says a platform is coming soon while it is not available, and drops the note once it is', () => {
    renderLanding('en');
    expect(stores()).toHaveTextContent('Android coming soon');
    cleanup();
    apps.links = { ios: { available: true, url: null }, android: { available: true, url: 'https://play.google.com/x' } };
    renderLanding('en');
    expect(stores().textContent).not.toMatch(/coming soon/);
    expect(within(stores()).getByRole('link', { name: 'Google Play' })).toBeInTheDocument();
  });

  it('reads the same in Arabic', () => {
    renderLanding('ar');
    const section = part('phone');
    expect(within(section).getByRole('heading', { level: 2 })).toHaveTextContent('من أي تطبيق، شاركه.');
    expect(within(section).getByRole('list', { name: 'تطبيقات الهاتف' })).toHaveTextContent('Android قريبًا');
  });

  it('claims no reports, analytics, or automation, in either language', () => {
    renderLanding('en');
    expect(partCopy('phone')).not.toMatch(BANNED_CLAIMS_EN);
    cleanup();
    renderLanding('ar');
    expect(bare(partCopy('phone'))).not.toMatch(BANNED_CLAIMS_AR);
  });
});

describe('LandingPage FAQ', () => {
  it('asks nine questions before the free plan is on, each one opening its answer', () => {
    renderLanding('en');
    const questions = within(part('faq')).getAllByRole('button');
    expect(questions).toHaveLength(9);
    expect(part('faq')).not.toHaveTextContent('Can I issue invoices');

    const first = questions[0];
    expect(first).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(first);
    expect(first).toHaveAttribute('aria-expanded', 'true');
    const answer = document.getElementById(first.getAttribute('aria-controls')!);
    expect(answer).not.toHaveAttribute('hidden');
  });

  it('asks in the page order: free, receipts, bills, accountant, businesses, currencies, sign-in, data, phone', () => {
    renderLanding('en');
    expect(within(part('faq')).getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Is there a free plan?',
      'Can it read my receipts?',
      'Can I track what I owe my suppliers?',
      'Can my accountant see my books?',
      'Can I track more than one business?',
      'Which currencies does it support?',
      'How do I protect my account?',
      'Where is my data stored?',
      'Does it work offline, or on my phone?',
    ]);
  });

  it('no longer asks about trying it without an account or about backups', () => {
    renderLanding('en');
    expect(part('faq')).not.toHaveTextContent('Can I try it without an account?');
    expect(part('faq')).not.toHaveTextContent('back up');
  });

  it('answers receipts read, the accountant and protecting the account', () => {
    renderLanding('en');
    fireEvent.click(screen.getByRole('button', { name: 'Can it read my receipts?' }));
    expect(part('faq')).toHaveTextContent('you check it before saving');
    fireEvent.click(screen.getByRole('button', { name: 'Can my accountant see my books?' }));
    expect(part('faq')).toHaveTextContent('Invite them by email to read a profile');
    fireEvent.click(screen.getByRole('button', { name: 'How do I protect my account?' }));
    expect(part('faq')).toHaveTextContent('two-step sign-in');
  });

  it('names every supported currency in the currency answer', () => {
    renderLanding('en');
    const faq = part('faq').textContent ?? '';
    expect(faq).toContain('US dollars');
    expect(faq).toContain('shekels');
    expect(faq).toContain('euros');
  });
});

describe('LandingPage language', () => {
  it('renders right to left in Arabic', () => {
    renderLanding('ar');
    expect(document.documentElement.dir).toBe('rtl');
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1).toHaveTextContent('شارك الإيصال. يُحفظ في دفاترك.');
  });

  it.each(['en', 'ar'] as const)('shows no raw translation keys (%s)', (language) => {
    renderLanding(language);
    expect(document.body.textContent).not.toMatch(/\blanding\.[a-zA-Z]/);
  });

  it("uses the app's own Record payment label in the payment chapter", () => {
    renderLanding('en');
    expect(part('chapter-payment')).toHaveTextContent('Record Payment');
  });
});

describe('LandingPage header button (MUT-77)', () => {
  beforeEach(() => installFakeIntersectionObserver());
  afterEach(() => vi.unstubAllGlobals());

  const heroCta = () => document.querySelector<HTMLAnchorElement>('.hero-cta-primary')!;
  const headerCta = () => document.querySelector<HTMLAnchorElement>('[data-part="header-cta"]')!;

  it('keeps it hidden until it is known that the hero button has scrolled away', () => {
    renderLanding('en');
    expect(headerCta()).toHaveAttribute('data-visible', 'false');

    FakeIntersectionObserver.reportFor(heroCta(), true);
    expect(headerCta()).toHaveAttribute('data-visible', 'false');

    FakeIntersectionObserver.reportFor(heroCta(), false);
    expect(headerCta()).toHaveAttribute('data-visible', 'true');

    FakeIntersectionObserver.reportFor(heroCta(), true);
    expect(headerCta()).toHaveAttribute('data-visible', 'false');
  });

  it('watches the hero button below the sticky bar, so it counts as gone once it slides under the bar', () => {
    renderLanding('en');
    const observer = FakeIntersectionObserver.instances.find((o) => o.observed.includes(heroCta()))!;
    expect(observer.options?.rootMargin).toMatch(/^-\d+px 0px 0px 0px$/);
  });

  it('stays hidden in a browser with no IntersectionObserver, where the hero button is the way in', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    renderLanding('en');
    expect(headerCta()).toHaveAttribute('data-visible', 'false');
  });
});

describe('LandingPage title (MUT-77)', () => {
  it('follows the active language', () => {
    renderLanding('en');
    expect(document.title).toBe("MTB3A — Share a receipt. It's filed.");

    fireEvent.click(screen.getByRole('button', { name: 'AR' }));
    expect(document.title).toBe('متابعة | شارك الإيصال. يُحفظ.');
  });
});

describe('LandingPage Malafat (MUT-174)', () => {
  const link = () => within(part('malafat')).getByRole('link');

  it('tells a firm on Malafat that MTB3A connects to it, with one link to Malafat in a new tab', () => {
    renderLanding('en');
    const band = part('malafat');
    expect(within(band).getByRole('heading', { level: 2 })).toHaveTextContent(
      'Your firm on Malafat? MTB3A connects to it.',
    );
    expect(within(band).getAllByRole('link')).toHaveLength(1);
    expect(link()).toHaveTextContent('See Malafat');
    expect(link()).toHaveAttribute('href', malafatUrl({ locale: 'en', medium: 'landing', content: 'landing-section' }));
    expect(link()).toHaveAttribute('target', '_blank');
    expect(link().getAttribute('rel')).toContain('noopener');
  });

  it("carries Malafat's own mark, decorative, in the band (MUT-1050)", () => {
    renderLanding('en');
    const band = part('malafat');
    expect(band.querySelector('.landing-malafat-mark-on-ink')).toHaveAttribute('src', '/brand/malafat-mark-on-dark.svg');
    expect(band.querySelector('.landing-malafat-mark-on-paper')).toHaveAttribute('src', '/brand/malafat-mark.svg');
    for (const mark of band.querySelectorAll('.landing-malafat-mark img')) expect(mark).toHaveAttribute('alt', '');
  });

  it("ties the capture claim to the firm's Malafat linked to the account, so it never implies Mutaba3a is part of Malafat", () => {
    renderLanding('en');
    expect(part('malafat')).toHaveTextContent("Link your firm's Malafat to your account");
    expect(part('malafat')).toHaveTextContent('MTB3A app');
  });

  it('says the link opens in a new tab', () => {
    renderLanding('en');
    expect(link()).toHaveAccessibleName('See Malafat (opens in a new tab)');
  });

  it('reads the same in Arabic, linking to Malafat in Arabic', () => {
    renderLanding('ar');
    const band = part('malafat');
    const title = within(band).getByRole('heading', { level: 2 });
    expect(title).toHaveTextContent('مكتبك على Malafat');
    expect(band).toHaveTextContent('اربط حساب مكتبك في Malafat بحسابك في متابعة');
    expect(link()).toHaveAccessibleName('اطّلع على Malafat (يُفتح في علامة تبويب جديدة)');
    expect(link()).toHaveAttribute('href', malafatUrl({ locale: 'ar', medium: 'landing', content: 'landing-section' }));
  });

  it('claims nothing automatic, no sync, no reports and nothing of the money-core spike', () => {
    renderLanding('en');
    expect(partCopy('malafat')).not.toMatch(BANNED_CLAIMS_EN);
    expect(partCopy('malafat')).not.toMatch(MONEY_CORE_EN);
    cleanup();
    renderLanding('ar');
    expect(bare(partCopy('malafat'))).not.toMatch(BANNED_CLAIMS_AR);
    expect(bare(partCopy('malafat'))).not.toMatch(MONEY_CORE_AR);
  });

  it('catches a banned claim however it is spelled', () => {
    for (const claim of ['payments sync', 'automated', 'automation', 'realtime']) {
      expect(claim).toMatch(BANNED_CLAIMS_EN);
    }
    for (const claim of ['مزامَنة', 'تقرير', 'إحصائيات', 'تلقائيًا', 'فوري']) {
      expect(bare(claim)).toMatch(BANNED_CLAIMS_AR);
    }
    for (const fine of ['رسوم الأتعاب', 'آليّة الدفع']) {
      expect(bare(fine)).not.toMatch(BANNED_CLAIMS_AR);
    }
    expect('part of Malafat').toMatch(MONEY_CORE_EN);
    expect(bare('جزء من Malafat')).toMatch(MONEY_CORE_AR);
  });
});

/**
 * MUT-369 (D1–D6): while the server says signup is open, the landing's way in is "Create an account" on the portal's
 * /signup, in the page language. While it is closed, or the server can't be asked, the page is exactly as today.
 */
describe('LandingPage self-service signup (MUT-369)', () => {
  const PORTAL = 'https://portal.test';
  const doors = (signup: boolean) =>
    vi.fn(async () => new Response(JSON.stringify({ signup, recovery: true }), { status: 200, headers: { 'content-type': 'application/json' } }));

  afterEach(() => vi.unstubAllGlobals());

  async function renderOpen(language: 'en' | 'ar') {
    vi.stubGlobal('__PORTAL_URL__', PORTAL);
    vi.stubGlobal('fetch', doors(true));
    renderLanding(language);
    await waitFor(() => expect(document.querySelector('.hero-cta-primary')).toHaveAttribute('href', `${PORTAL}/signup?lang=${language}&from=home&site_lang=${language}&ref_kind=direct`));
  }

  it('leads with "Create an account" on the portal signup page, in a new tab, in the bar too', async () => {
    await renderOpen('en');
    const hero = part('hero');
    const create = within(hero).getByRole('link', { name: /^Create an account/ });
    expect(create).toHaveAttribute('href', `${PORTAL}/signup?lang=en&from=home&site_lang=en&ref_kind=direct`);
    expect(create).toHaveAttribute('target', '_blank');
    expect(create.getAttribute('rel')).toContain('noopener');
    expect(hero).not.toHaveTextContent('Request an account');
    expect(hero).not.toHaveTextContent(/no public sign-up/);
    const bar = document.querySelector('[data-part="header-cta"]')!;
    expect(bar).toHaveAttribute('href', `${PORTAL}/signup?lang=en&from=home&site_lang=en&ref_kind=direct`);
    expect(bar).toHaveTextContent('Create an account');
  });

  it('lists Create an account first in Get it and keeps the request form for those who want help (D6)', async () => {
    await renderOpen('en');
    const getIt = part('get-it');
    const options = within(getIt).getAllByRole('link');
    expect(options[0]).toHaveAccessibleName(/^Create an account/);
    expect(options[0]).toHaveAttribute('href', `${PORTAL}/signup?lang=en&from=home&site_lang=en&ref_kind=direct`);
    expect(within(getIt).getByRole('heading', { name: 'Want us to set it up for you?' })).toBeInTheDocument();
    expect(within(getIt).getByRole('form')).toBeInTheDocument();
    expect(getIt).not.toHaveTextContent(/no public sign-up/);
    // The options sit above the form
    const request = getIt.querySelector('[data-part="get-it-request"]')!;
    const optionsBlock = getIt.querySelector('.landing-get-it-options')!;
    expect(optionsBlock.compareDocumentPosition(request) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('points the free-plan answer at signing up', async () => {
    await renderOpen('en');
    fireEvent.click(screen.getByRole('button', { name: 'Is there a free plan?' }));
    expect(part('faq')).toHaveTextContent('create an account with your email address');
  });

  it('opens signup in Arabic from the Arabic page', async () => {
    await renderOpen('ar');
    expect(within(part('hero')).getByRole('link', { name: /^أنشئ حسابًا/ })).toHaveAttribute('href', `${PORTAL}/signup?lang=ar&from=home&site_lang=ar&ref_kind=direct`);
    expect(within(part('get-it')).getByRole('heading', { name: 'تريد أن نُعدّه لك؟' })).toBeInTheDocument();
  });

  it('makes no price, checkout or banned claim on the open page, in either language', async () => {
    await renderOpen('en');
    // The words signup brings (the mocks' sample amounts are not prices): no price or checkout (MUT-365 is v3)
    fireEvent.click(screen.getByRole('button', { name: 'Is there a free plan?' }));
    const signupCopy = ['.hero-cta', '.landing-get-it-options', '#get-it-request-title', '.landing-faq-answer:not([hidden])']
      .map((selector) => document.querySelector(selector)?.textContent ?? '')
      .join(' ');
    expect(signupCopy).toContain('Create an account');
    expect(signupCopy).not.toMatch(/[₪$€]\s?\d|\d\s?(₪|\$|USD|ILS)|\/month|per month|a month|checkout|trial|price/i);
    // The parts signup changes that the banned-claims rule already covers (the hero's "instantly" predates it)
    for (const name of ['get-it', 'phone']) expect(partCopy(name)).not.toMatch(BANNED_CLAIMS_EN);
    cleanup();
    resetSignupDoorForTests();
    await renderOpen('ar');
    for (const name of ['get-it', 'phone']) expect(bare(partCopy(name))).not.toMatch(BANNED_CLAIMS_AR);
  });

  it.each([
    ['closed', () => doors(false)],
    ['unreachable', () => vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')))],
    ['erroring', () => vi.fn(async () => new Response('{}', { status: 503 }))],
  ])('is today\'s page while signup is %s', async (_state, makeFetch) => {
    vi.stubGlobal('__PORTAL_URL__', PORTAL);
    const fetchFn = makeFetch();
    vi.stubGlobal('fetch', fetchFn);
    renderLanding('en');
    // MUT-365: the page also asks for the plans; one doors question is what counts here.
    await waitFor(() => expect(fetchFn.mock.calls.filter(([url]) => String(url).endsWith('/v1/self-service'))).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelector('.hero-cta-primary')).toHaveAttribute('href', '#get-it');
    expect(part('hero')).toHaveTextContent('Request an account');
    expect(within(part('get-it')).getByRole('heading', { name: 'Request an account' })).toBeInTheDocument();
    expect(document.querySelector('main')?.textContent).not.toContain('Create an account');
  });
});

/**
 * MUT-731: while the server says the free Starter plan is on (and signup is open), the page says so: the hero, Get it
 * and the FAQ, which also asks about invoicing (MUT-736 ships with it). Before then nothing names Starter.
 */
describe('LandingPage free Starter plan (MUT-731)', () => {
  const PORTAL = 'https://portal.test';
  const doors = (body: Record<string, boolean>) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));

  afterEach(() => vi.unstubAllGlobals());

  async function renderWith(body: Record<string, boolean>, language: 'en' | 'ar' = 'en') {
    vi.stubGlobal('__PORTAL_URL__', PORTAL);
    vi.stubGlobal('fetch', doors(body));
    renderLanding(language);
    await waitFor(() => expect(document.querySelector('.hero-cta-primary')).toHaveAttribute('href', `${PORTAL}/signup?lang=${language}&from=home&site_lang=${language}&ref_kind=direct`));
  }

  it('says Starter is free in the hero and Get it, and the buttons say Start free', async () => {
    await renderWith({ signup: true, starterPlan: true });
    expect(part('hero')).toHaveTextContent('Starter is free.');
    expect(part('hero')).toHaveTextContent('straight into your books');
    expect(within(part('hero')).getByRole('link', { name: /^Start free/ })).toHaveAttribute('href', `${PORTAL}/signup?lang=en&from=home&site_lang=en&ref_kind=direct`);
    expect(document.querySelector('[data-part="header-cta"]')).toHaveTextContent('Start free');
    expect(part('get-it')).toHaveTextContent('Start on Starter, free. Move to Solo, Business or Firm when you need more.');
    expect(part('get-it').querySelector('.landing-get-it-note')).toBeNull();
    expect(within(part('get-it')).getAllByRole('link')[0]).toHaveAccessibleName(/^Start free/);
  });

  it('answers yes to the free plan, and asks about invoicing', async () => {
    await renderWith({ signup: true, starterPlan: true });
    expect(within(part('faq')).getAllByRole('button')).toHaveLength(10);
    expect(within(part('faq')).getAllByRole('button')[1]).toHaveTextContent('Can I issue invoices and receipts?');
    fireEvent.click(screen.getByRole('button', { name: 'Is there a free plan?' }));
    expect(part('faq')).toHaveTextContent('Yes, Starter: one business');
    fireEvent.click(screen.getByRole('button', { name: 'Can I issue invoices and receipts?' }));
    expect(part('faq')).toHaveTextContent('tax invoice/receipt documents, credit notes and transaction invoices');
  });

  it('names no price, checkout or trial', async () => {
    await renderWith({ signup: true, starterPlan: true });
    for (const name of ['Is there a free plan?', 'Can I issue invoices and receipts?']) fireEvent.click(screen.getByRole('button', { name }));
    const copy = ['.hero-cta-note', '.landing-subheadline-large', '.landing-faq-answer:not([hidden])']
      .flatMap((selector) => Array.from(document.querySelectorAll(selector), (el) => el.textContent ?? ''))
      .join(' ');
    expect(copy).toContain('Starter');
    expect(copy).not.toMatch(/[₪$€]\s?\d|\d\s?(₪|\$|USD|ILS)|\/month|per month|checkout|trial|price/i);
  });

  it('reads the same in Arabic', async () => {
    await renderWith({ signup: true, starterPlan: true }, 'ar');
    expect(part('hero')).toHaveTextContent('برنامج البداية مجاني');
    expect(within(part('hero')).getByRole('link', { name: /^ابدأ مجانًا/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'هل يوجد برنامج اشتراك مجاني؟' }));
    expect(part('faq')).toHaveTextContent('نعم، برنامج البداية');
  });

  it.each([
    ['the server has it off', { signup: true, starterPlan: false }],
    ['the server is older and says nothing', { signup: true }],
  ])('names no Starter and asks nothing about invoicing while %s', async (_case, body) => {
    await renderWith(body);
    // The due-date calculator's own "Invoice date" label is a tool, not a product claim.
    const main = document.querySelector('main')!.cloneNode(true) as HTMLElement;
    main.querySelectorAll('[data-part="tools"], [data-part="home-calculator"]').forEach((el) => el.remove());
    expect(main.textContent).not.toMatch(/Starter|invoicing|issue (tax )?invoices?|tax invoice/i);
    expect(within(part('faq')).getAllByRole('button')).toHaveLength(9);
    expect(pageParts()).not.toContain('chapter-invoices');
  });

  it('adds the invoices chapter, after receipts, only while Starter is on', async () => {
    await renderWith({ signup: true, starterPlan: true });
    expect(pageParts().slice(2, 6)).toEqual(['chapter-receipts', 'chapter-statements', 'chapter-invoices', 'chapter-accountant']);
    expect(within(part('chapter-invoices')).getByRole('heading', { level: 2 })).toHaveTextContent('Tax invoice, sent from your phone.');
  });
});

/**
 * MUT-1080 (epic MUT-1067, launch stage 3): "Forward the email. Filed." appears only while the portal's door says receipts by email
 * is open to every paid account, so shipping the website earlier advertises nothing.
 */
describe('LandingPage "Forward the email. Filed." (MUT-1080)', () => {
  const PORTAL = 'https://portal.test';
  const doors = (body: Record<string, boolean>) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));

  afterEach(() => vi.unstubAllGlobals());

  async function renderWith(body: Record<string, boolean>, language: 'en' | 'ar' = 'en') {
    vi.stubGlobal('__PORTAL_URL__', PORTAL);
    const fetchFn = doors(body);
    vi.stubGlobal('fetch', fetchFn);
    renderLanding(language);
    await waitFor(() => expect(fetchFn).toHaveBeenCalled());
    await waitFor(() => expect(document.querySelector('.landing-page')).not.toBeNull());
  }

  it('shows the block right after receipts, with its address, once the door is open', async () => {
    await renderWith({ signup: true, emailReceipts: true });
    await waitFor(() => expect(pageParts()).toContain('chapter-forward'));
    const parts = pageParts();
    expect(parts[parts.indexOf('chapter-receipts') + 1]).toBe('chapter-forward');
    const block = part('chapter-forward');
    expect(within(block).getByRole('heading', { level: 2 })).toHaveTextContent('Forward the email. Filed.');
    expect(block).toHaveTextContent('receipts@mtb3a.cloud');
    expect(block.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('reads in Arabic with the signed-off line, the address kept left to right', async () => {
    await renderWith({ signup: false, emailReceipts: true }, 'ar');
    await waitFor(() => expect(pageParts()).toContain('chapter-forward'));
    const block = part('chapter-forward');
    expect(within(block).getByRole('heading', { level: 2 })).toHaveTextContent('حوّله بالبريد. حُفظ.');
    expect(block.querySelector('.landing-forward-address')).toHaveAttribute('dir', 'ltr');
    expect(block.querySelector('svg')).toHaveAttribute('data-dir', 'rtl');
  });

  it.each([
    ['the server has it off', { signup: true, emailReceipts: false }],
    ['the server is older and says nothing', { signup: true }],
  ])('shows nothing about it while %s', async (_case, body) => {
    await renderWith(body);
    await waitFor(() => expect(document.querySelector('.hero-cta-primary')).toHaveAttribute('href', `${PORTAL}/signup?lang=en&from=home&site_lang=en&ref_kind=direct`));
    expect(pageParts()).not.toContain('chapter-forward');
    expect(document.querySelector('main')?.textContent).not.toMatch(/receipts@|Forward the email/);
  });
});

/**
 * MUT-1064 (epic MUT-1055): the Books check block appears only while the portal's door says the books check is
 * published (BOOKS_CHECK with BOOKS_CHECK_PUBLIC), so shipping the website earlier, or turning the feature on for
 * the testers, advertises nothing. The copy is the signed-off deck (MUT-1056 §2); no "audit" claim, no "freelancer".
 */
describe('LandingPage Books check block (MUT-1064)', () => {
  const PORTAL = 'https://portal.test';
  const doors = (body: Record<string, boolean>) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));

  afterEach(() => vi.unstubAllGlobals());

  async function renderWith(body: Record<string, boolean>, language: 'en' | 'ar' = 'en') {
    vi.stubGlobal('__PORTAL_URL__', PORTAL);
    const fetchFn = doors(body);
    vi.stubGlobal('fetch', fetchFn);
    renderLanding(language);
    await waitFor(() => expect(fetchFn).toHaveBeenCalled());
    await waitFor(() => expect(document.querySelector('.landing-page')).not.toBeNull());
  }

  it('shows the signed-off headline, promise line, four finds and the plan chip once the door is open', async () => {
    await renderWith({ signup: true, booksCheck: true });
    await waitFor(() => expect(pageParts()).toContain('chapter-books-check'));
    const block = part('chapter-books-check');
    expect(within(block).getByRole('heading', { level: 2 })).toHaveTextContent("See what's missing.");
    expect(block).toHaveTextContent('Every receipt on its expense. Nothing twice.');
    expect(Array.from(block.querySelectorAll('li'), (li) => li.textContent)).toEqual(['Copies', 'Receipts for recorded expenses', 'Expenses with no receipt', 'Small differences']);
    expect(block).toHaveTextContent('On paid plans');
    expect(block.querySelector('a, button')).toBeNull();
    expect(block.textContent).not.toMatch(/audit|compliance|freelanc/i);
  });

  it('reads in Arabic with the signed-off lines and the right-to-left art, a dark twin beside each', async () => {
    await renderWith({ signup: false, booksCheck: true }, 'ar');
    await waitFor(() => expect(pageParts()).toContain('chapter-books-check'));
    const block = part('chapter-books-check');
    expect(within(block).getByRole('heading', { level: 2 })).toHaveTextContent('النواقص أمامك.');
    expect(block).toHaveTextContent('كل إيصال على مصروفه، ولا شيء مرتين.');
    expect(block).toHaveTextContent('في برامج الاشتراك المدفوعة');
    const imgs = Array.from(block.querySelectorAll('img'), (img) => img.getAttribute('src') ?? '');
    expect(imgs).toHaveLength(2);
    expect(imgs.every((src) => /books-check-hero-rtl/.test(src))).toBe(true);
    expect(imgs.some((src) => /-dark/.test(src))).toBe(true);
    expect(block.querySelector('.landing-books-check-art')).toHaveAttribute('aria-hidden', 'true');
  });

  it('sits after the receipts chapters', async () => {
    await renderWith({ signup: true, booksCheck: true });
    await waitFor(() => expect(pageParts()).toContain('chapter-books-check'));
    const parts = pageParts();
    expect(parts.indexOf('chapter-books-check')).toBeGreaterThan(parts.indexOf('chapter-receipts'));
  });

  it.each([
    ['the server has it off', { signup: true, booksCheck: false }],
    ['the server is older and says nothing', { signup: true }],
  ])('shows nothing about it while %s', async (_case, body) => {
    await renderWith(body);
    await waitFor(() => expect(document.querySelector('.hero-cta-primary')).toHaveAttribute('href', `${PORTAL}/signup?lang=en&from=home&site_lang=en&ref_kind=direct`));
    expect(pageParts()).not.toContain('chapter-books-check');
    expect(document.querySelector('main')?.textContent).not.toMatch(/Books check|See what's missing/);
  });
});

/** The 2026-11 refresh and MUT-1668: receipts, invoices (Starter only), the accountant line and the sign-in line; no Soon strip. */
describe('LandingPage refresh chapters (2026-11)', () => {
  it('reads receipts as a chapter with its own heading and the scan result mock', () => {
    renderLanding('en');
    const section = part('chapter-receipts');
    expect(within(section).getByRole('heading', { level: 2 })).toHaveTextContent('Ten receipts, one share.');
    expect(section).toHaveTextContent("A week's receipts in one go.");
    expect(within(section).getByRole('img', { name: 'Review receipt' })).toBeInTheDocument();
  });

  it('says what the accountant can do, in one small chapter', () => {
    renderLanding('en');
    const section = part('chapter-accountant');
    expect(within(section).getByRole('heading', { level: 2 })).toHaveTextContent('Your accountant sees it too.');
    expect(section).toHaveTextContent('Invite them to read along. End access any time.');
  });

  it('has no Soon strip: nothing is announced before it is live', () => {
    renderLanding('en');
    expect(pageParts()).not.toContain('soon');
    expect(document.querySelector('main')?.textContent).not.toMatch(/Soon in MTB3A/);
  });

  it('says the sign-in options once, in the privacy band', () => {
    renderLanding('en');
    expect(part('privacy')).toHaveTextContent('Two-step sign-in and passkeys.');
  });

  it('claims nothing live for what is soon: no bank or card statement in the live chapters', () => {
    renderLanding('en');
    for (const name of ['chapter-clients', 'chapter-payment', 'chapter-receipts', 'chapter-businesses', 'chapter-accountant']) {
      expect(partCopy(name)).not.toMatch(/bank|card statement/i);
    }
  });

  it.each(['en', 'ar'] as const)('keeps the new chapters free of banned claims and prices (%s)', (language) => {
    renderLanding(language);
    for (const name of ['chapter-receipts', 'chapter-accountant', 'privacy']) {
      const copy = partCopy(name);
      if (language === 'en') expect(copy).not.toMatch(/checkout|price|trial|instant|real[- ]?time|seamless/i);
      else expect(bare(copy)).not.toMatch(BANNED_CLAIMS_AR);
    }
  });

  it('reads the new chapters in Arabic', () => {
    renderLanding('ar');
    expect(within(part('chapter-receipts')).getByRole('heading', { level: 2 })).toHaveTextContent('10 إيصالات في مشاركة واحدة.');
    expect(part('chapter-accountant')).toHaveTextContent('محاسبك يراه فورًا.');
  });

  it('keeps the mocks out of the reading order: each is one labelled image', () => {
    renderLanding('en');
    expect(within(part('chapter-receipts')).getAllByRole('img')).toHaveLength(1);
  });
});

/**
 * MUT-365 (Basel, 2026-12-07: public prices): once the portal's GET /v1/plans answers, the page shows the plans with
 * their prices, between the businesses chapter and the accountant. The honesty rule flips here and only here: the
 * pricing section names amounts, and each equals the served plans; every other part still names none.
 */
describe('LandingPage prices (MUT-365)', () => {
  const PORTAL = 'https://portal.test';
  const LIMITS = { businesses: 1, partners: 0, documentsPerMonth: 50, scansPerMonth: 100, aiReadsPerMonth: 100, emailReceiptsPerMonth: 50, accountantMessagesPerMonth: 300, members: 0, employees: 1_000_000 };
  const pair = (month: number) => ({ month, year: month * 10 });
  const PLANS = {
    plans: [
      { plan: 'starter', limits: { ...LIMITS, documentsPerMonth: 3, scansPerMonth: 12 }, scheduled: [], prices: null, launch: null },
      { plan: 'solo', limits: LIMITS, scheduled: [], prices: { ILS: pair(3900), USD: pair(1200) }, launch: null },
      { plan: 'business', limits: { ...LIMITS, businesses: 3, partners: 2 }, scheduled: [], prices: { ILS: pair(8900), USD: pair(2700) }, launch: null },
      { plan: 'firm', limits: { ...LIMITS, businesses: 6, partners: 2, members: 5 }, scheduled: [], prices: { ILS: pair(24900), USD: pair(7500) }, launch: null },
    ],
  };
  const routed = (plans: unknown) =>
    vi.fn(async (url: string) =>
      url.endsWith('/v1/plans')
        ? new Response(JSON.stringify(plans), { status: 200 })
        : new Response(JSON.stringify({ signup: true, starterPlan: true }), { status: 200 }),
    );

  afterEach(() => vi.unstubAllGlobals());

  async function renderPriced(language: 'en' | 'ar', plans: unknown = PLANS) {
    vi.stubGlobal('__PORTAL_URL__', PORTAL);
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'Asia/Jerusalem' } as Intl.ResolvedDateTimeFormatOptions);
    vi.stubGlobal('fetch', routed(plans));
    renderLanding(language);
    await waitFor(() => expect(document.querySelector('main [data-part="pricing"]')).not.toBeNull());
  }

  it('shows the plans after the businesses chapter, then the privacy band, and the answers after the platforms', async () => {
    await renderPriced('en');
    const parts = pageParts();
    expect(parts.indexOf('pricing')).toBe(parts.indexOf('chapter-businesses') + 1);
    expect(parts[parts.indexOf('pricing') + 1]).toBe('privacy');
    expect(parts.indexOf('answers')).toBeGreaterThan(parts.indexOf('malafat'));
  });

  it('names only the served amounts, and nothing else on the page names a price', async () => {
    await renderPriced('en');
    const pricing = part('pricing');
    const amounts = (pricing.textContent ?? '').match(/₪[\d,]+/g) ?? [];
    const served = new Set(PLANS.plans.flatMap((p) => (p.prices ? [p.prices.ILS.month * 12, p.prices.ILS.year] : [])).map((minor) => `₪${(minor / 100).toLocaleString('en-US')}`));
    expect(amounts.length).toBeGreaterThan(0);
    for (const amount of amounts) expect(served).toContain(amount);
    // The illustrations' sample amounts are not prices: only a part's own words count.
    const words = (name: string) => {
      const copy = part(name).cloneNode(true) as HTMLElement;
      copy.querySelectorAll('.hero-visual, .landing-mock, [data-part="devices-mock"], [aria-hidden="true"]').forEach((el) => el.remove());
      return copy.textContent ?? '';
    };
    for (const name of pageParts().filter((n) => n !== 'pricing' && n !== null)) {
      // The answers may speak of billing in words (no amount: the amounts rule above and below holds for them too)
      const rule = name === 'answers' ? /[₪$€]\s?\d|\d\s?(₪|\$|USD|ILS)/ : /[₪$€]\s?\d|\d\s?(₪|\$|USD|ILS)|\/month|per month|checkout|trial/i;
      expect(`${name}: ${words(name!)}`).not.toMatch(rule);
    }
  });

  it('answers the free-plan question with the prices above', async () => {
    await renderPriced('en');
    fireEvent.click(screen.getByRole('button', { name: 'Is there a free plan?' }));
    expect(part('faq')).toHaveTextContent('Starter is free. Solo, Business and Firm are paid monthly or yearly; the prices are above.');
  });

  it('shows no section, and today’s answer, when the plans have no prices', async () => {
    vi.stubGlobal('__PORTAL_URL__', PORTAL);
    const unpriced = { plans: PLANS.plans.map((p) => ({ ...p, prices: null })) };
    const fetchFn = routed(unpriced);
    vi.stubGlobal('fetch', fetchFn);
    renderLanding('en');
    await waitFor(() => expect(fetchFn.mock.calls.some(([url]) => String(url).endsWith('/v1/plans'))).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(pageParts()).not.toContain('pricing');
  });

  it('keeps Arabic prices in Latin digits, with the Arabic VAT line', async () => {
    await renderPriced('ar');
    expect(part('pricing').textContent).not.toMatch(/[٠-٩]/);
    expect(part('pricing')).toHaveTextContent('هذه الأسعار لا تشمل ضريبة القيمة المضافة');
  });
});
