import type { SiteLanguage } from '../pages/landing/seo/languages.ts';

/**
 * MUT-2263 (ADR-660): what MTB3A is, in one place. llms.txt's summary, the Organization and SoftwareApplication
 * `description` and (offered to the store-listing housekeeper) the listings all read these lines, so an assistant
 * meets the same facts wherever it looks. One or two sentences per language; leads with sharing a receipt (GTM
 * 2026-12-11), never says "compliant" or "certified", never "Israel" in Arabic or English. Draft until Basel or a
 * native reviewer approves. Pure and dependency-free.
 */
export const ENTITY_DESCRIPTION: Readonly<Record<SiteLanguage, string>> = {
  ar: 'متابعة (MTB3A): شارك الإيصال فيُحفظ في دفاترك. تعرف من عليه لك مال، وما دخل وما خرج، لكل عملة، وتصدر فواتير ضريبية من هاتفك، ويرى محاسبك ما يحتاجه.',
  he: 'MTB3A: משתפים קבלה והיא נשמרת בספרים שלכם. יודעים מי חייב לכם כסף, מה נכנס ומה יצא, לפי מטבע, מפיקים חשבוניות מס מהטלפון, ורואה החשבון רואה מה שהוא צריך.',
  en: 'MTB3A saves a receipt when you share it. You see who owes you money, what came in and what went out, per currency, issue tax invoices from your phone, and your accountant sees what they need.',
};
