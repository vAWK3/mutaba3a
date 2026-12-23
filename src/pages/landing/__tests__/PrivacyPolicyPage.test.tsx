import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { LanguageProvider } from '../../../lib/i18n';
import { ThemeProvider } from '../../../lib/theme';
import { PrivacyPolicyPage } from '../PrivacyPolicyPage';

function renderPage(language: 'en' | 'ar', search = '') {
  localStorage.setItem('mutaba3a-language', language);
  return render(
    <ThemeProvider>
      <LanguageProvider>
        <PrivacyPolicyPage search={search} />
      </LanguageProvider>
    </ThemeProvider>
  );
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('PrivacyPolicyPage', () => {
  it('renders the title as the page heading, then the footer', () => {
    renderPage('en');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Privacy Policy');
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
  });

  it('covers the hosted web portal and the iPhone and Android apps, not any retired local app', () => {
    renderPage('en');
    const intro = document.querySelector('.privacy-policy-intro')?.textContent ?? '';
    expect(intro).toContain('iPhone');
    expect(intro).toContain('Android');
    // MUT-150 review: the website is in scope, since the policy describes what it sends
    expect(intro).toContain("MTB3A's website");
    expect(intro).not.toMatch(/\bMac\b|\bWindows\b/);
  });

  it('says the mobile apps use an account and store data on a server, and names the processor', () => {
    renderPage('en');
    expect(screen.getByRole('heading', { level: 2, name: /iPhone and Android/ })).toBeInTheDocument();
    const text = document.querySelector('main')?.textContent ?? '';
    expect(text).toMatch(/account/i);
    expect(text).toContain('Google Cloud');
  });

  it('tells people how to close their account, and what is deleted, anonymised and kept (MUT-333, MUT-382)', () => {
    renderPage('en');
    const heading = screen.getByRole('heading', { level: 2, name: /Deleting your account/ });
    const section = heading.parentElement?.textContent ?? '';
    expect(section).toContain('Close my account');
    expect(section).toMatch(/under You › Account/);
    expect(section).toMatch(/on the Account tab/);
    expect(section).toMatch(/For 30 days you can sign in and keep your account/);
    expect(section).toMatch(/the records you added stay, without your name/);
    expect(section).toMatch(/a random internal ID, never your name or email/);
    expect(section).toMatch(/invoices for what you paid/);
    // MUT-644 (ADR-277 D1/D7 as amended 2026-11-25): each issued document outlives the account by 7 full tax years after its year (MUT-1450).
    expect(section).toMatch(/the tax documents you issued with MTB3A and the business details printed on them, each for 7 full tax years after the year it was issued/);
    expect(section).toMatch(/write to us and we'll send you the full archive/);
    expect(section).toMatch(/once you have it, you can ask us to delete them sooner/);
    expect(section).toMatch(/before version 0\.1\.13/);
    // Closing is self-service now, and uninstalling never promised to clear the Keychain (MUT-382 #1, #4)
    expect(section).not.toMatch(/email info@/);
    expect(section).not.toMatch(/uninstalling/i);
  });

  it('says what the hosted-account request form collects, that Netlify receives it, and what it is for (MUT-186)', () => {
    renderPage('en');
    const heading = screen.getByRole('heading', { level: 2, name: /ask for an account/ });
    const section = heading.parentElement?.textContent ?? '';
    expect(section).toContain('Netlify');
    expect(section).toMatch(/only to reply with an offer/);
    expect(section).toContain('info@mtb3a.com');
    // The whole truth: the spam filter, the technical details, and how long requests are kept (qa-reconcile F2)
    expect(section).toContain('Akismet');
    expect(section).toMatch(/IP address/);
    expect(section).toMatch(/within 12 months/);
  });

  it('names Netlify among the processors and makes the request form an explicit exception (MUT-186)', () => {
    renderPage('en');
    const body = (name: RegExp) => screen.getByRole('heading', { level: 2, name }).parentElement?.textContent ?? '';
    expect(body(/Who else handles your data/)).toContain('Netlify');
    expect(body(/The short version/)).toMatch(/request form/);
    expect(body(/What reaches the network/)).toMatch(/request form/);
  });

  it('explains the anonymous usage counts right after "No ads, no tracking" (MUT-154, ADR-090)', () => {
    renderPage('en');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings.indexOf('Anonymous usage counts')).toBe(headings.indexOf('No ads, no tracking') + 1);
    const body = (name: RegExp) => screen.getByRole('heading', { level: 2, name }).parentElement?.textContent ?? '';
    const usage = body(/Anonymous usage counts/);
    expect(usage).toMatch(/PostHog, hosted in the EU/);
    expect(usage).toMatch(/without cookies/);
    expect(usage).toMatch(/your location/);
    expect(body(/Who else handles your data/)).toContain('PostHog');
    expect(body(/What reaches the network/)).toMatch(/visit counts .* to PostHog/);
    expect(body(/The short version/)).not.toMatch(/The one thing our website can send us/);
  });

  it('says the servers, the portal and the phone apps send error reports, what they hold, and that Sentry in the EU keeps them (MUT-148, MUT-149, MUT-151, ADR-091)', () => {
    renderPage('en');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings.indexOf('Reminders and the daily check-in')).toBe(headings.indexOf('Anonymous usage counts') + 1);
    expect(headings.indexOf('Error reports')).toBe(headings.indexOf('Reminders and the daily check-in') + 1);
    const body = (name: RegExp) => screen.getByRole('heading', { level: 2, name }).parentElement?.textContent ?? '';
    const reports = body(/Error reports/);
    expect(reports).toMatch(/Before a report is sent, we remove amounts, names, notes, contact details, request contents, your IP address, and anything you type/);
    expect(reports).toMatch(/When the iPhone or Android app itself crashes, Sentry's own scrubbing removes them instead/);
    expect(reports).toMatch(/share extension, widgets and Siri shortcuts/);
    expect(reports).toMatch(/Our servers send a report when a request fails on our side/);
    expect(reports).toMatch(/The iPhone and Android apps send a report when the app crashes or hits an error it can't recover from/);
    expect(reports).toMatch(/They never attach screenshots or what's on your screen/);
    expect(reports).toMatch(/the hosted portal sends one when a page crashes in your browser/);
    // MUT-150 (eng D8): what the website really sends. MUT-382: the retired free apps are no longer named.
    expect(reports).toMatch(/Our website sends a report when one of its pages crashes or hits an error/);
    expect(reports).toMatch(/The website's reports include no account at all\./);
    expect(reports).not.toMatch(/free web app/);
    expect(reports).not.toMatch(/fails to load/);
    const noTracking = body(/No ads, no tracking/);
    expect(noTracking).not.toMatch(/crash reporting/);
    expect(noTracking).toMatch(/Our website, our servers, the hosted portal, and the iPhone and Android apps send error reports when something breaks/);
    expect(noTracking).not.toMatch(/free apps/);
    // MUT-382 #7: our log lines hold no IP; Google Cloud's request record holds the connecting address
    expect(noTracking).toMatch(/Our own log lines never include your IP address/);
    expect(noTracking).toMatch(/usually Cloudflare's rather than yours/);
    expect(body(/Who else handles your data/)).toMatch(/Sentry, hosted in the EU, receives the error reports/);
    expect(body(/What reaches the network/)).toMatch(/The mobile apps connect to MTB3A's servers, to Sentry for error reports/);
    expect(body(/What reaches the network/)).toMatch(/The hosted portal also sends the error reports described under "Error reports" to Sentry/);
    // One sentence for what the website sends, not two "also"s (review D2)
    expect(body(/What reaches the network/)).toMatch(/The website also sends the error reports described under "Error reports" to Sentry and the anonymous visit counts described under "Anonymous usage counts" to PostHog\./);
    // MUT-151's phone and MUT-155's PostHog sentences stay (regression contract)
    expect(body(/What reaches the network/)).toMatch(/hosted portal connects to MTB3A's servers and, if you turned on anonymous usage, to PostHog/);
  });

  it('says the same about error reports in Arabic', () => {
    renderPage('ar');
    const reports = screen.getByRole('heading', { level: 2, name: 'تقارير الأعطال' }).parentElement?.textContent ?? '';
    expect(reports).toContain('ترسل خوادمنا تقريرًا عندما يفشل طلب بسبب خلل من جهتنا');
    expect(reports).toContain('ويرسل تطبيقا iPhone وAndroid تقريرًا عندما يتعطّل التطبيق');
    expect(reports).toContain('Sentry');
    const noTracking = screen.getByRole('heading', { level: 2, name: 'لا إعلانات، لا تتبّع' }).parentElement?.textContent ?? '';
    expect(noTracking).not.toContain('أو تقارير الأعطال أو');
    expect(noTracking).toContain('يرسل موقعنا وخوادمنا والبوابة المستضافة وتطبيقا iPhone وAndroid تقارير أعطال عند حدوث خلل');
    expect(reports).toContain('يرسل موقعنا تقريرًا عندما تتعطّل إحدى صفحاته أو تواجه خطأً');
    expect(reports).toContain('ولا تتضمن تقارير الموقع أي حساب على الإطلاق.');
    expect(reports).not.toContain('تطبيق الويب المجاني');
    const network = screen.getByRole('heading', { level: 2, name: 'ما يصل إلى الشبكة' }).parentElement?.textContent ?? '';
    expect(network).toContain('ويرسل الموقع أيضًا تقارير الأعطال الموضّحة في قسم «تقارير الأعطال» إلى Sentry، وإحصاءات الزيارات المجهولة الموضّحة في قسم «إحصاءات استخدام مجهولة» إلى PostHog.');
    expect(reports).toContain('وترسل البوابة المستضافة تقريرًا عندما تتعطّل صفحة في متصفحك');
  });

  it('says what the portal counts, where it is turned off, and that it reaches PostHog only if turned on (MUT-155)', () => {
    renderPage('en');
    const body = (name: RegExp) => screen.getByRole('heading', { level: 2, name }).parentElement?.textContent ?? '';
    const usage = body(/Anonymous usage counts/);
    expect(usage).toMatch(/If you share from the hosted portal, it sends a short note/);
    expect(usage).toMatch(/turn it off from the account menu/);
    // The portal sentence sits before the closing paragraph
    expect(usage.indexOf('If you share from the hosted portal')).toBeLessThan(usage.indexOf('These counts are used only'));
    expect(body(/What reaches the network/)).toMatch(/hosted portal connects to MTB3A's servers and, if you turned on anonymous usage, to PostHog/);
  });

  it('says what the phone apps count, where they are turned off, and that they reach PostHog only if turned on (MUT-157)', () => {
    renderPage('en');
    const body = (name: RegExp) => screen.getByRole('heading', { level: 2, name }).parentElement?.textContent ?? '';
    const usage = body(/Anonymous usage counts/);
    expect(usage).toMatch(/If you share from the iPhone or Android apps, they send a short note/);
    expect(usage).toMatch(/If you turn it off in Settings/);
    expect(usage.indexOf('If you share from the iPhone or Android apps')).toBeLessThan(usage.indexOf('These counts are used only'));
    const network = body(/What reaches the network/);
    expect(network).toMatch(/The mobile apps connect to MTB3A's servers, to Sentry for error reports, to the private storage that holds your receipts, and, if you turned on anonymous usage, to PostHog/);
    expect(network).not.toMatch(/The mobile apps connect only to/);
  });

  it('says the same in Arabic', () => {
    renderPage('ar');
    expect(screen.getByRole('heading', { level: 2, name: 'إحصاءات استخدام مجهولة' }).parentElement?.textContent).toContain('إن شاركت من تطبيقَي iPhone وAndroid');
    expect(screen.getByRole('heading', { level: 2, name: 'إحصاءات استخدام مجهولة' }).parentElement?.textContent).toContain('إن شاركت من البوابة المستضافة');
    const usage = screen.getByRole('heading', { level: 2, name: 'إحصاءات استخدام مجهولة' }).parentElement?.textContent ?? '';
    expect(usage).toContain('PostHog');
    expect(usage).toContain('دون ملفات تعريف ارتباط');
    expect(screen.getByRole('heading', { level: 2, name: 'لا إعلانات، لا تتبّع' })).toBeInTheDocument();
  });

  it('says receipts are read on our own servers by default, and by Anthropic, in whatever region it uses, only if the person turns AI reading on and agrees; the read text is not kept (MUT-441 AC9, MUT-1008, MUT-1319)', () => {
    renderPage('en');
    const body = (name: RegExp) => screen.getByRole('heading', { level: 2, name }).parentElement?.textContent ?? '';
    const entered = body(/What you enter/);
    expect(entered).toMatch(/Receipts you upload may be read automatically on MTB3A's own servers, to suggest the amount, date, currency and vendor/);
    expect(entered).toMatch(/By default the reading is done by software we run ourselves, and no other company sees your receipts/);
    expect(entered).toMatch(/AI reading is off by default\. It is an option on paid plans: before it turns on, you see that Anthropic reads your receipts, in whatever region Anthropic uses, and you agree/);
    expect(entered).toMatch(/a receipt or invoice with missing fields is also read by Anthropic's AI model/);
    expect(entered).not.toMatch(/Google|Vertex/);
    expect(entered).not.toMatch(/no AI language model reads them/);
    expect(entered).toMatch(/We don't keep the text read from a receipt, only the suggested fields, and you review them before you save the expense/);
    const others = body(/Who else handles your data/);
    expect(others).toMatch(/our own software does it on those servers, so no other company reads it/);
    expect(others).toMatch(/AI reading is off by default\. Only if you turn it on in the app's privacy settings, and agree there, does a receipt or invoice with missing fields also go to Anthropic/);
    expect(others).toMatch(/Anthropic processes it in whatever region it uses, which may be outside Israel and the EU/);
    expect(others).toMatch(/Anthropic's AI model \(Claude\)/);
    expect(others).not.toMatch(/Vertex/);
    expect(others).toMatch(/does not use this data to train models/);
    expect(others).toMatch(/We keep only the suggested fields\. Turn it off at any time and no more receipts are sent/);
  });

  it('says the same about reading receipts in Arabic (MUT-441, AC9)', () => {
    renderPage('ar');
    const body = (name: string) => screen.getByRole('heading', { level: 2, name }).parentElement?.textContent ?? '';
    const entered = body('ما الذي تُدخله');
    expect(entered).toContain('وقد تُقرأ الإيصالات التي ترفعها آليًا على خوادم متابعة الخاصة');
    expect(entered).toContain('تتم القراءة افتراضيًا ببرنامج نشغّله بأنفسنا، فلا تطّلع على إيصالاتك أي شركة أخرى');
    expect(entered).toContain('القراءة بالذكاء الاصطناعي مُطفأة افتراضيًا');
    expect(entered).toContain('ترى أن Anthropic تقرأ إيصالاتك، في أي منطقة تستخدمها Anthropic، وتوافق على ذلك');
    expect(entered).not.toContain('Vertex');
    expect(entered).not.toContain('ولا يقرؤها أي نموذج لغوي');
    expect(entered).toContain('ولا نحتفظ بالنص المقروء من الإيصال، بل بالحقول المقترحة فقط');
    const others = body('من يتعامل مع بياناتك أيضًا');
    expect(others).toContain('يقرؤه برنامجنا الخاص على تلك الخوادم');
    expect(others).toContain('ولا يذهب إيصال أو فاتورة ناقصة الحقول إلى Anthropic إلا إن شغّلتَها من إعدادات الخصوصية في التطبيق ووافقتَ هناك');
    expect(others).toContain('تعالج Anthropic ذلك في أي منطقة تستخدمها');
    expect(others).not.toContain('Vertex');
    expect(others).toContain('ولا نحتفظ إلا بالحقول المقترحة');
  });

  it('gives MTB3A’s own contact address, and never the old Malafat one (MUT-382, B2)', () => {
    renderPage('en');
    expect(document.querySelector('main')?.textContent).toContain('info@mtb3a.com');
    expect(document.querySelector('main')?.textContent).not.toContain('info@malafat.app');
  });

  it('states where the records, backups and logs live, how they are encrypted, and the processors it was missing (MUT-382)', () => {
    renderPage('en');
    const body = (name: RegExp) => screen.getByRole('heading', { level: 2, name }).parentElement?.textContent ?? '';
    const hosted = body(/Where your records live/);
    expect(hosted).toMatch(/our daily backups stay there too/);
    expect(hosted).toMatch(/Google Cloud encrypts your records, receipts and backups/);
    expect(hosted).toMatch(/kept by Google Cloud for 30 days, and may be stored outside the europe-west1 region/);
    expect(hosted).toMatch(/can technically reach your data/);
    expect(hosted).not.toMatch(/Our team opens your records only/);
    const sharing = body(/Who else handles your data/);
    expect(sharing).toContain('Stripe');
    expect(sharing).toMatch(/never reach our servers/);
    expect(sharing).not.toContain('{MAILBOX_PROVIDER}');
    expect(body(/Emails we send/)).toMatch(/a passkey is added/);
    expect(body(/Emails we send/)).toMatch(/the day it will be deleted/);
    expect(body(/Anonymous usage counts/)).toMatch(/the page you came from, any campaign tags/);
  });

  it('renders right to left in Arabic with no raw translation keys', () => {
    renderPage('ar');
    expect(document.documentElement.dir).toBe('rtl');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('سياسة الخصوصية');
    expect(document.body.textContent).not.toMatch(/\blanding\.[a-zA-Z]/);
  });

  it.each([
    ['en', 'MTB3A — Privacy Policy'],
    ['ar', 'متابعة — سياسة الخصوصية'],
  ] as const)('names the tab in the active language (%s, MUT-77)', (language, title) => {
    renderPage(language);
    expect(document.title).toBe(title);
  });

  it('says where hosted records live, how they are backed up and processed, and when they are deleted (MUT-324)', () => {
    renderPage('en');
    const heading = screen.getByRole('heading', { level: 2, name: /Where your records live/ });
    const section = heading.parentElement?.textContent ?? '';
    for (const fact of ['europe-west1', '14 days', 'Sentry', 'PostHog', 'only if you agree', '30 days', 'terms of service']) {
      expect(section).toContain(fact);
    }
  });

  it('links the terms of service from the footer (MUT-324)', () => {
    renderPage('en');
    expect(within(screen.getByRole('contentinfo')).getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/en/terms');
  });
});

/** MUT-356: a link from the phone or the portal names its language (`?lang`), as /terms does. */
describe('PrivacyPolicyPage ?lang', () => {
  /** The element that carries the text's own language and direction. */
  const textOf = (title: string) => screen.getByRole('heading', { level: 1, name: title }).parentElement;

  it('?lang=en shows the English policy on an Arabic site, left to right, and changes nothing stored', () => {
    renderPage('ar', '?lang=en');
    expect(textOf('Privacy Policy')).toHaveAttribute('lang', 'en');
    expect(textOf('Privacy Policy')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByRole('heading', { level: 2, name: 'Anonymous usage counts' })).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
    expect(localStorage.getItem('mutaba3a-language')).toBe('ar');
  });

  it('?lang=ar shows the Arabic policy on an English site, right to left', () => {
    renderPage('en', '?lang=ar');
    expect(textOf('سياسة الخصوصية')).toHaveAttribute('lang', 'ar');
    expect(textOf('سياسة الخصوصية')).toHaveAttribute('dir', 'rtl');
    expect(screen.getByRole('heading', { level: 2, name: 'إحصاءات استخدام مجهولة' })).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('ltr');
    expect(localStorage.getItem('mutaba3a-language')).toBe('en');
  });

  it('an unknown ?lang falls back to the page language', () => {
    renderPage('ar', '?lang=fr');
    expect(textOf('سياسة الخصوصية')).not.toHaveAttribute('lang');
    expect(document.body.textContent).not.toMatch(/\blanding\.[a-zA-Z]/);
  });
});

/** MUT-382 (epic MUT-558): accountant access, share links and what was downloaded through them. */
describe('PrivacyPolicyPage accountant access and share links (MUT-382)', () => {
  const sectionOf = (name: string | RegExp) => screen.getByRole('heading', { level: 2, name }).parentElement?.textContent ?? '';

  it('adds "Sharing with your accountant" and "Share links" right after "Who else handles your data", and dates the revision', () => {
    renderPage('en');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    const sharing = headings.indexOf('Who else handles your data');
    expect(headings.slice(sharing + 1, sharing + 3)).toEqual(['Sharing with your accountant', 'Share links']);
    expect(document.querySelector('main')?.textContent).toContain('Last updated December 24, 2026');
  });

  it('says what an accountant reads, for how long an invite works, that they change nothing, and who ends it', () => {
    renderPage('en');
    const accountant = sectionOf('Sharing with your accountant');
    expect(accountant).toMatch(/works for 14 days/);
    expect(accountant).toMatch(/can read that one profile/);
    expect(accountant).toMatch(/Excel report and a zip of the receipts for whole months/);
    expect(accountant).toMatch(/They can't add, change or delete anything/);
    expect(accountant).toMatch(/when they last viewed/);
    expect(accountant).toMatch(/files your accountant \(or someone you gave a link\) already downloaded are their copy, held under their own responsibilities\. We can't recall them\./);
  });

  it('says a share link is shown once, stored only as fingerprints, PIN-gated, capped and what is kept about visitors', () => {
    renderPage('en');
    const links = sectionOf('Share links');
    expect(links).toMatch(/1, 7 or 30 days/);
    expect(links).toMatch(/We show you the link once/);
    expect(links).toMatch(/scrambled fingerprint of the link and of the PIN/);
    expect(links).toMatch(/shows nothing about you or the profile/);
    expect(links).toMatch(/after 5 wrong PINs the link locks for good/);
    expect(links).toMatch(/at most 3 devices/);
    expect(links).toMatch(/up to 8 hours/);
    expect(links).toMatch(/IP address briefly, in memory, .* and don't store it/);
    expect(links).toMatch(/When a link has been over for 30 days, we delete its devices' records/);
  });

  it('names the invite email, the people you share with, the public pages’ counts and what closing an account ends', () => {
    renderPage('en');
    expect(sectionOf('Emails we send')).toMatch(/we use that address only for the invite/);
    expect(sectionOf(/Who else handles your data/)).toMatch(/anyone you give a share link and its PIN/);
    expect(sectionOf(/Anonymous usage counts/)).toMatch(/pages for share links and accountant invites count the same way, without cookies/);
    // The Accountant plan is off: its offer and checkout counts are not described (Basel, 2026-11-07)
    expect(sectionOf(/Anonymous usage counts/)).not.toMatch(/Accountant plan/);
    expect(sectionOf(/What reaches the network/)).toMatch(/share-link and accountant-invite pages/);
    const deletion = sectionOf(/Deleting your account/);
    expect(deletion).toMatch(/your accountants and your share links can't open the profiles you own/);
    expect(deletion).toMatch(/If you're an accountant, your access to the profiles shared with you is deleted with your account/);
  });

  it('says the same in Arabic', () => {
    renderPage('ar');
    expect(sectionOf('المشاركة مع محاسبك')).toContain('صالحة لمدة 14 يومًا');
    expect(sectionOf('المشاركة مع محاسبك')).toContain('ولا نستطيع استرجاعها');
    const links = sectionOf('روابط المشاركة');
    expect(links).toContain('بصمة مُجزّأة للرابط ولرمز PIN');
    expect(links).toContain('3 أجهزة على الأكثر');
    expect(links).toContain('ولا نخزّنه');
    expect(links).toContain('بعد مرور 30 يومًا على انتهاء الرابط، نحذف سجلات أجهزته');
    expect(sectionOf('من يتعامل مع بياناتك أيضًا')).toContain('رابط مشاركة ورمزه');
    expect(sectionOf('إحصاءات استخدام مجهولة')).toContain('صفحتا روابط المشاركة ودعوات المحاسبين');
    expect(document.querySelector('main')?.textContent).toContain('آخر تحديث: 24 كانون الأول 2026');
  });
});

/**
 * MUT-369 (ADR-159 §9): the policy names what self-service signup adds. A draft until Basel approves the wording
 * (before-release.md); these tests pin what the draft must keep saying.
 */
describe('PrivacyPolicyPage self-service signup (MUT-369)', () => {
  const sectionOf = (name: string | RegExp) => screen.getByRole('heading', { level: 2, name }).parentElement?.textContent ?? '';

  it('adds "When you create an account" and "Emails we send" right after where records live', () => {
    renderPage('en');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    const records = headings.indexOf('Where your records live');
    expect(headings.slice(records + 1, records + 3)).toEqual(['When you create an account', 'Emails we send']);
  });

  it('says what Turnstile receives and never receives, and that the domain lookups send only the domain (DNS, RDAP)', () => {
    renderPage('en');
    const create = sectionOf('When you create an account');
    expect(create).toContain('Cloudflare Turnstile');
    expect(create).toMatch(/receives your IP address and details about your browser and device, and never what you type/);
    expect(create).toContain('public DNS records');
    expect(create).toContain('RDAP');
    expect(create).toMatch(/Only the domain name is sent in these lookups, never the rest of your address/);
    // MUT-737 (ADR-289): open sign-up, no review; MUT-732 dropped the review sentence
    expect(create).not.toMatch(/reviewed by our team/);
    expect(create).toMatch(/We keep the result of these checks/);
    expect(create).toMatch(/24 hours/);
  });

  it('names Resend, where it sends from and where its records sit, and that mail carries no amounts or tracking', () => {
    renderPage('en');
    const email = sectionOf('Emails we send');
    expect(email).toContain('Resend');
    expect(email).toContain('EU (Ireland)');
    expect(email).toContain('in the United States, under its data processing agreement');
    expect(email).toMatch(/never include amounts or your records/);
    // MUT-2052 (approved by Basel 2026-12-23): promotional links are measured, other mail is not.
    expect(email).toContain("In our promotional emails, a link to MTB3A tells us which link you opened");
    expect(email).toContain("We don't track whether you open any email, or which links you click in our other emails.");
    expect(email).not.toContain("don't track whether you open any of them");
    // MUT-535 (ADR-259): the one mail that carries amounts, named, with how to turn it off.
    expect(email).toMatch(/Once a month, while you pay, try or use the free Starter plan, we email you a summary of the month before/);
    expect(email).toMatch(/turn it off with the link in it or in You › Notifications/);
    expect(email).toMatch(/bounces permanently or you mark it as spam/);
  });

  it('lists Cloudflare and Resend among those who handle data, and the doors question among what reaches the network', () => {
    renderPage('en');
    expect(sectionOf(/Who else handles your data/)).toMatch(/Cloudflare carries the connections .* Resend sends our emails/);
    const network = sectionOf(/What reaches the network/);
    expect(network).toMatch(/asks our servers whether sign-up and the free plan are open/);
    expect(network).toMatch(/connect to Cloudflare Turnstile/);
    expect(sectionOf(/iPhone and Android: your account/)).not.toMatch(/no public sign-up/);
  });

  it("names the portal's trial-reminder notes and payments in the usage counts (MUT-418 TD-219, D9)", () => {
    renderPage('en');
    const usage = sectionOf(/Anonymous usage counts/);
    expect(usage).toMatch(/an income, an expense or a payment received, and when it shows the free trial's reminder to add a card and whether you chose to add one or not/);
  });

  it('names budgets among what a person enters (MUT-1513)', () => {
    renderPage('en');
    expect(sectionOf(/What you enter/)).toContain('optional expenses, budgets, notes');
    cleanup();
    renderPage('ar');
    expect(sectionOf('ما الذي تُدخله')).toContain('ومصاريف اختيارية، والموازنات، والملاحظات');
  });

  it('names the weekly guide as the third promotional email, with its record kept 13 months (MUT-2053, approved by Basel 2026-12-23)', () => {
    renderPage('en');
    const email = sectionOf(/Emails we send/);
    expect(email).toContain('That offer, the monthly product-news email and the weekly guide, both described below, are the only promotional emails we send.');
    expect(email).toContain("at most one email a week about a feature you haven't used yet");
    expect(email).toContain('stops only the guide. We keep a record of the guides we sent you for 13 months');
    cleanup();
    renderPage('ar');
    const ar = sectionOf('الرسائل التي نرسلها');
    expect(ar).toContain('ولا نرسل من الرسائل الترويجية إلا هذا العرض ورسالة أخبار المنتج الشهرية والدليل الأسبوعي');
    expect(ar).toContain('ولا يوقف إيقافها الرسائلَ');
    expect(ar).toContain('رسالة واحدة في الأسبوع على الأكثر عن ميزة لم تستخدمها بعد');
    expect(ar).toContain('نحتفظ بذلك 13 شهرًا ونحذفه مع حسابك');
  });

  it('says the come-back offer is a promotional email with the sender and an unsubscribe, and no longer a «פרסומת» label (ADR-602, MUT-2050)', () => {
    renderPage('en');
    const email = sectionOf(/Emails we send/);
    expect(email).not.toContain('«פרסומת»');
    // MUT-732 (ADR-286): Barmajiyat Ltd is the sender
    expect(email).toContain('Barmajiyat Ltd, our address and how to contact us');
    expect(email).not.toContain('Narabnd');
    expect(email).toMatch(/Unsubscribe link, which also works with your email app's own unsubscribe button/);
    expect(email).not.toContain('[TODO');
    cleanup();
    renderPage('ar');
    const ar = sectionOf('الرسائل التي نرسلها');
    expect(ar).not.toContain('«פרסומת»');
    expect(ar).toContain('Barmajiyat Ltd');
  });

  it('names the product MTB3A throughout the English text (MUT-400 D4: this is the next real revision)', () => {
    renderPage('en');
    expect(document.querySelector('main')?.textContent).not.toContain('Mutaba3a');
  });

  it('says the same in Arabic', () => {
    renderPage('ar');
    const create = sectionOf('عند إنشاء حساب');
    expect(create).toContain('Cloudflare Turnstile');
    expect(create).toContain('RDAP');
    expect(create).toContain('لا يُرسَل في عمليات البحث هذه إلا اسم النطاق');
    const email = sectionOf('الرسائل التي نرسلها');
    expect(email).toContain('Resend');
    expect(email).toContain('الاتحاد الأوروبي (أيرلندا)');
    expect(email).toContain('في الولايات المتحدة');
    expect(sectionOf('من يتعامل مع بياناتك أيضًا')).toContain('Cloudflare');
    expect(sectionOf('ما يصل إلى الشبكة')).toContain('إن كان التسجيل والخطة المجانية متاحين');
    expect(sectionOf('إحصاءات استخدام مجهولة')).toContain('وعند ظهور تذكير التجربة المجانية بإضافة بطاقة');
    expect(sectionOf(/iPhone وAndroid: حسابك/)).not.toContain('لا يوجد تسجيل عام');
  });
});

describe('PrivacyPolicyPage consent answers and push tokens (MUT-1116, epic MUT-1110)', () => {
  const sectionOf = (name: string | RegExp) => screen.getByRole('heading', { level: 2, name }).parentElement?.textContent ?? '';

  it('says the usage answer is kept with the account, when it is asked again, and that the counts are anonymous (en)', () => {
    renderPage('en');
    const usage = sectionOf(/Anonymous usage counts/);
    expect(usage).toContain('Your answer (yes or no), the version of the question you answered, where you answered');
    expect(usage).toContain("are kept with your account, so your other devices don't ask again");
    expect(usage).toContain('After a yes we never ask again');
    expect(usage).toContain('we ask once more only if we later change what the question means');
    expect(usage).toContain('a no you set yourself in Settings or the account menu is never asked again');
    expect(usage).toContain('We also count how many people answer yes or no to each version of the question, never together with your account or the time');
    expect(usage).toContain('are not linked to your account, and start only after you say yes');
    expect(usage).not.toMatch(/asks? you once/);
  });

  it('says what a push token is, what a notification carries, and when it is removed (en)', () => {
    renderPage('en');
    const mobile = sectionOf(/iPhone and Android: your account and our servers/);
    expect(mobile).toContain("we keep that phone's push token with your account for as long as you stay signed in on it");
    expect(mobile).toContain('It sometimes carries a count');
    // MUT-617: the four server notices, what they never carry, and the send record
    expect(mobile).toContain('your accountant accepted your invite or asked you for receipts');
    expect(mobile).toContain('never a name, an amount or the text of a receipt');
    expect(mobile).toContain('We keep a record of each notice we send');
    expect(mobile).toContain('Signing out, closing your account, or the platform reporting the token as no longer valid removes the token');
    expect(sectionOf(/Who else handles your data/)).toContain('Firebase Cloud Messaging delivers the notifications');
  });

  it('says the same in Arabic', () => {
    renderPage('ar');
    const usage = sectionOf('إحصاءات استخدام مجهولة');
    expect(usage).toContain('يُحفظ مع حسابك جوابك (نعم أو لا)، ورقم نسخة السؤال الذي أجبت عنه');
    expect(usage).toContain('فلا تسألك أجهزتك الأخرى مجددًا');
    expect(usage).toContain('لا نسألك مرة أخرى إلا إذا غيّرنا لاحقًا معنى السؤال');
    expect(usage).toContain('دون ربط ذلك بحسابك أو بوقت الإجابة');
    const mobile = sectionOf('iPhone وAndroid: حسابك وخوادمنا');
    expect(mobile).toContain('نحتفظ برمز الإشعارات الخاص بذلك الهاتف مع حسابك');
    expect(mobile).toContain('وأحيانًا عددًا');
    expect(mobile).toContain('ولا يحمل اسمًا ولا مبلغًا ولا نص إيصال');
    expect(mobile).toContain('ونحتفظ بسجل لكل إشعار أُرسل');
    expect(sectionOf('من يتعامل مع بياناتك أيضًا')).toContain('Firebase Cloud Messaging');
  });

  // MUT-1079 / MUT-1080: the approved receipts-by-email paragraph is back, on the intake domain mtb3a.cloud (the apex
  // domain is Microsoft 365's and is never the receipts address).
  it.each([
    ['en', 'Receipts by email'],
    ['ar', 'الإيصالات بالبريد'],
  ] as const)('names the receipts address on mtb3a.cloud and Cloudflare (%s)', (language, title) => {
    const { container } = renderPage(language);
    const section = screen.getByRole('heading', { level: 2, name: title }).parentElement?.textContent ?? '';
    expect(section).toContain('receipts@mtb3a.cloud');
    expect(section).toContain('Cloudflare');
    expect(container.textContent).not.toMatch(/receipts@mtb3a\.com/);
  });
});

/** MUT-1234 (epic MUT-1222): the moments ledger, learning from activity and the product-news email. */
describe('PrivacyPolicyPage moments and product news (MUT-1234)', () => {
  const sectionOf = (name: string | RegExp) => screen.getByRole('heading', { level: 2, name }).parentElement?.textContent ?? '';

  it('adds "How we time tips and notices" after the error reports section and says what is kept, for how long and where it never goes', () => {
    renderPage('en');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings[headings.indexOf('Error reports') + 1]).toBe('How we time tips and notices');
    const moments = sectionOf('How we time tips and notices');
    expect(moments).toContain('holds no receipt, amount, name or note');
    expect(moments).toContain('never send it to PostHog or any other analytics tool');
    expect(moments).toContain('13 months');
  });

  it('names the monthly product-news email and how to stop it', () => {
    renderPage('en');
    const email = sectionOf('Emails we send');
    expect(email).toContain('product-news email');
    expect(email).toContain('Unsubscribe link that works in one click');
    expect(email).toContain('Product news in You › Notifications');
    expect(email).not.toContain('That offer is the only promotional email we send');
  });

  it('says the same in Arabic', () => {
    renderPage('ar');
    expect(sectionOf('كيف نختار وقت التلميحات والإشعارات')).toContain('13 شهرًا');
    expect(sectionOf('الرسائل التي نرسلها')).toContain('أخبار المنتج');
  });

  describe('the 2026-11-25 rewrite, published (MUT-732)', () => {
    const abroadOf = () => screen.getByRole('heading', { level: 2, name: /Information stored outside Israel|المعلومات المحفوظة خارج إسرائيل/ }).parentElement?.textContent ?? '';

    it('names Barmajiyat Ltd as responsible, no lawyer notes and no software house yet', () => {
      renderPage('en');
      const main = document.querySelector('main')?.textContent ?? '';
      expect(sectionOf('Who is responsible for your information')).toContain('Barmajiyat Ltd');
      expect(sectionOf('Who is responsible for your information')).toContain('we are the owner of that database');
      expect(main).not.toContain('[TODO');
      expect(main).not.toContain('Narabnd');
    });

    it('keeps pilot recordings 90 days in Google Cloud in Israel', () => {
      renderPage('en');
      expect(sectionOf('Watched pilot sessions')).toContain('90 days after the session, in Google Cloud in Israel');
    });

    it('says data abroad and AI reading at the person’s own risk, naming europe-west1 until the switch flips', () => {
      renderPage('en');
      expect(abroadOf()).toContain("Google Cloud's europe-west1 region in Belgium");
      expect(abroadOf()).not.toContain('me-west1');
      expect(abroadOf()).toContain('at your own risk');
    });

    it('names me-west1 and the AWS copy once staged, in Arabic too', () => {
      vi.stubEnv('VITE_PRIVACY_HOSTING', 'israel');
      renderPage('ar');
      expect(abroadOf()).toContain('منطقة me-west1 لدى Google Cloud في تل أبيب');
      expect(abroadOf()).toContain('على مسؤوليتك');
      expect(abroadOf()).not.toContain('europe-west1');
    });
  });

  describe('where the records live (MUT-1213, ADR-433): the staged Israel wording', () => {
    const hostedOf = () => screen.getByRole('heading', { level: 2, name: /Where your records live|أين تُحفظ سجلّاتك/ }).parentElement?.textContent ?? '';

    it('names europe-west1 and the live date until the switch flips', () => {
      renderPage('en');
      expect(hostedOf()).toContain('europe-west1 region (Belgium)');
      expect(hostedOf()).not.toContain('me-west1');
      expect(hostedOf()).not.toContain('il-central-1');
      expect(document.querySelector('main')?.textContent).toContain('Last updated December 24, 2026');
    });

    it('names me-west1, the weekly AWS copy in Tel Aviv and receipt AI by Anthropic (off by default), and never europe-west1, once staged (en)', () => {
      vi.stubEnv('VITE_PRIVACY_HOSTING', 'israel');
      renderPage('en');
      const hosted = hostedOf();
      expect(hosted).toContain("Google Cloud's me-west1 region (Tel Aviv, Israel), and our daily backups stay there too");
      expect(hosted).toContain('Once a week we also store an encrypted copy of your records with Amazon Web Services in its il-central-1 region (Tel Aviv, Israel)');
      expect(hosted).toContain('AI reading is off by default; if you turn it on and agree, a receipt or invoice with missing fields is processed by Anthropic, in whatever region Anthropic uses');
      expect(hosted).not.toContain("Google's AI service");
      expect(hosted).toContain('outside the me-west1 region');
      expect(hosted).not.toContain('europe-west1');
      expect(hosted).toContain('14 days');
    });

    it('says the same in Arabic, right to left (ar)', () => {
      vi.stubEnv('VITE_PRIVACY_HOSTING', 'israel');
      renderPage('ar');
      const hosted = hostedOf();
      expect(hosted).toContain('منطقة me-west1 (تل أبيب، إسرائيل)');
      expect(hosted).toContain('Amazon Web Services في منطقتها il-central-1 (تل أبيب، إسرائيل)');
      expect(hosted).toContain('تعالج Anthropic الإيصال أو الفاتورة الناقصة الحقول، في أي منطقة تستخدمها Anthropic');
      expect(hosted).not.toContain('europe-west1');
      expect(document.documentElement.dir).toBe('rtl');
    });
  });
});

/** MUT-1238 (support desk): what we keep when you write to support, for how long, and that it goes with the account. */
describe('PrivacyPolicyPage writing to support (MUT-1238)', () => {
  const sectionOf = (name: string) => screen.getByRole('heading', { level: 2, name }).parentElement?.textContent ?? '';

  it('follows the moments section and gives the thread, screenshot and account-deletion terms (en)', () => {
    renderPage('en');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings[headings.indexOf('How we time tips and notices') + 1]).toBe('Writing to support');
    const support = sectionOf('Writing to support');
    expect(support).toContain('24 months after its last message');
    expect(support).not.toMatch(/screenshot/i);
    expect(support).toContain('When your account is deleted, your threads are deleted with it');
    expect(support).toContain('holds no amount, name or document');
    expect(support).toContain("our staff may use Anthropic's AI model to draft a reply from the text of a thread");
    expect(support).toContain('we remove email addresses, bank account numbers and other long numbers from it');
    expect(support).toContain('A person checks every draft before sending it, and your documents are never sent');
  });

  it('names support drafts beside receipt reading, outside AI reading, and keeps threads 24 months in retention (MUT-1512, en)', () => {
    renderPage('en');
    expect(sectionOf('Who else handles your data')).toContain('whether or not AI reading is on');
    expect(sectionOf('Who else handles your data')).not.toContain('nothing more is sent');
    expect(sectionOf('Information stored outside Israel')).toContain('Anthropic also processes the text of a support thread when our staff use it to draft a reply');
    expect(sectionOf('How long we keep information')).toContain('Support threads: 24 months after the last message');
  });

  it('says the same in Arabic', () => {
    renderPage('ar');
    const support = sectionOf('عند مراسلة الدعم');
    expect(support).toContain('24 شهرًا');
    expect(support).not.toContain('لقطة');
    expect(support).toContain('عند حذف حسابك');
    expect(support).toContain('Anthropic');
    expect(support).toContain('نحذف منه عناوين البريد الإلكتروني وأرقام الحسابات المصرفية والأرقام الطويلة الأخرى');
    expect(sectionOf('كم نحتفظ بالمعلومات')).toContain('محادثات الدعم: 24 شهرًا بعد آخر رسالة');
  });
});

/** MUT-1494 (epic MUT-1493, ADR-510): confirmed statements are kept until deleted; unconfirmed reads go after 7 days. */
describe('PrivacyPolicyPage bank and card statements (MUT-1494)', () => {
  const sectionOf = (name: string) => screen.getByRole('heading', { level: 2, name }).parentElement?.textContent ?? '';

  it('gives the 7-day rule, the keep-until-deleted rule, deletion and account closing (en)', () => {
    renderPage('en');
    const statements = sectionOf('Bank and card statements');
    expect(statements).toContain('we delete all of it 7 days after you upload it');
    expect(statements).toContain('we keep it until you delete it');
    expect(statements).toContain('the file and rows go at once');
    expect(statements).toContain('within 30 days');
    expect(statements).toContain('never appear in our logs or error reports');
  });

  it('says the same in Arabic', () => {
    renderPage('ar');
    const statements = sectionOf('كشوف الحساب وكشوف البطاقات');
    expect(statements).toContain('بعد 7 أيام');
    expect(statements).toContain('إلى أن تحذفه أنت');
    expect(statements).toContain('خلال 30 يومًا');
  });
});
