# Privacy policy: receipts by email (APPROVED by Basel 2026-12-03, Cloudflare named)

> **Pulled from the live policy for web 0.9.0 (2026-12-03, Basel: receipts by email waits for the next release).** The en/ar
> text below is exactly what was live; put it back with the feature: `git show 3f89bce2d -- src | git apply` (the
> `receiptsByEmail` key in `PrivacyPolicyPage.tsx` and both `landing.json` files). Before it returns, change the address
> and the provider to the intake route chosen for the next release (the apex `mtb3a.com` is Microsoft 365's; MUT-1080).
> **MUT-1257 (2026-12-04):** the route is chosen: `receipts@inbox.mtb3a.com`, still Cloudflare Email Routing (on the
> `inbox` subdomain), so the provider sentence stands. The paragraphs below carry the new address (only the address
> changed); the restored commit still says `receipts@mtb3a.com`, so replace it in both `landing.json` files after the
> `git apply`. Basel approves the address change with the policy's return.

MUT-1079, epic MUT-1067. Drafted for Basel's approval and legal review together with the other privacy drafts. **Approved. English and Arabic were in the live policy (`landing.privacyPolicy.receiptsByEmail`, MUT-1079) until web 0.9.0 pulled them (see the note above). The Hebrew below waits for legal Hebrew text support (MUT-686 D10: Hebrew readers get the English policy).** It must be approved and live before stage 2 of the launch (MUT-1080). Review the Arabic and Hebrew with the English; the policy's own translation files stay the source of truth once it is accepted.

Where it goes: the policy's section on what we collect and keep, after the paragraph on receipts you upload, and the list of service providers.

## EN

**Receipts by email.** If you use receipts by email, we receive the emails that you, or an address you have confirmed, forward to receipts@inbox.mtb3a.com. We keep the email and its files for as long as a receipt made from it exists, and delete them with that receipt; an email that added no receipt is kept for 30 days at most, and an email held because the monthly limit was reached is kept until it is added or for 31 days. Mail from an address you have not confirmed is not kept: we do not store it, and our logs hold no address or content. Inbound mail passes through Cloudflare, our service provider for receiving email, which does not store it. If you have turned on AI reading, the text of an email with no attachment may be read by it, as an uploaded receipt is, and only then.

## AR

**الإيصالات بالبريد.** إذا استخدمتَ الإيصالات بالبريد، فإننا نستلم الرسائل التي تعيد توجيهها أنت أو عنوان وثّقتَه إلى receipts@inbox.mtb3a.com. نحتفظ بالرسالة وملفاتها ما دام الإيصال المأخوذ منها قائمًا، ونحذفها معه. أما الرسالة التي لم تُضِف إيصالًا فنحتفظ بها 30 يومًا كحدّ أقصى، والرسالة التي بقيت بالانتظار لاكتمال الحدّ الشهري نحتفظ بها إلى أن تُضاف أو 31 يومًا. الرسائل الواردة من عنوان لم توثّقه لا نحتفظ بها: لا نخزّنها، ولا تحتوي سجلاتنا على عنوان أو محتوى. تمرّ الرسائل الواردة عبر Cloudflare، مزوّد الخدمة لدينا لاستقبال البريد، ولا يخزّنها. وإذا فعّلتَ القراءة بالذكاء الاصطناعي، فقد يُقرأ بها نص الرسالة التي لا مرفق فيها، كما يُقرأ الإيصال المرفوع، ولا يحدث ذلك إلا حينئذٍ.

## HE

**קבלות במייל.** אם אתם משתמשים בקבלות במייל, אנו מקבלים את המיילים שאתם, או כתובת שאישרתם, מעבירים אל receipts@inbox.mtb3a.com. אנו שומרים את המייל ואת קבציו כל עוד קיימת קבלה שנוצרה ממנו, ומוחקים אותם יחד איתה. מייל שלא הוסיף קבלה נשמר עד 30 ימים לכל היותר, ומייל שממתין כי המכסה החודשית התמלאה נשמר עד שיתווסף או עד 31 ימים. מייל מכתובת שלא אישרתם אינו נשמר: איננו מאחסנים אותו, ובשגרות הרישום שלנו אין כתובת או תוכן. מיילים נכנסים עוברים דרך Cloudflare, ספק השירות שלנו לקבלת דואר, שאינו מאחסן אותם. אם הפעלתם קריאה בבינה מלאכותית, ייתכן שהטקסט של מייל בלי קובץ מצורף ייקרא בה, כמו קבלה שהועלתה, ורק אז.

## Facts the text rests on (for the reviewer)

- The raw email is stored in the attachments bucket at `org/<profile>/inbound-emails/<id>.eml` (plan D5, ADR-390). It lives as long as any receipt that points to it. Outcome-only rows keep no file after 30 days; a held email keeps its file until it is filed or expires at 31 days (`server/src/receipt-email/` maintenance job).
- Unknown or spoofed mail is never stored: counted in logs and metrics only, no addresses, subjects or bodies (plan D4, D9).
- Cloudflare Email Routing and an Email Worker receive the mail and post it to our API; nothing is stored at Cloudflare (spike-1068.md §2). It is a new sub-processor for inbound mail.
- AI reading of an email's text runs only when the owner of the profile's payer opted in (plan D7b, MUT-1006's consent), and counts on the shared AI cap.
- Not in this text, on purpose: the monthly limits (plan data, they change without a release) and the Gmail confirmation link (kept encrypted for 7 days, then dropped).

## Open for Basel

- Approve or change the wording, in all three languages.
- Whether the policy names Cloudflare (as drafted) or only "our email provider".
- The version date of the policy and its acceptance flow (the policy changes under MUT-732's process).
