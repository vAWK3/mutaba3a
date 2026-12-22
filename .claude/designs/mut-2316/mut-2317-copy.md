# MUT-2317 · Copy for email-first sign-in and sign-up

Status: **approved by Basel, 2026-12-20** (no native review yet). The Review Desk (MUT-2257 to MUT-2272) is not built yet, so this file stands in for it. Wireframes: `mut-2317-wireframes.html` (strings updated to match).

Classified as product UI plus legal names (terms, privacy), so the stricter row applies. Existing shipped strings are reused where they already say it. Glossary rules applied: **Next** is «التالي» / הבא, never «متابعة» (the Arabic brand name, G10); Email in Hebrew is דוא״ל; the official page names are the ones the site ships.

## New strings

| Key (proposed) | ar | en | he |
|---|---|---|---|
| `hosted.auth.method.code` | رمز عبر البريد الإلكتروني | Email code | קוד בדוא״ל |
| `hosted.auth.method.passkey` | مفتاح المرور | Passkey | מפתח גישה |
| `hosted.auth.otherWay` | طريقة أخرى | Another way | דרך אחרת |
| `hosted.auth.changeEmail` | تغيير | Change | שינוי |
| `hosted.signup.submit` (changed) | التالي | Next | הבא |
| `hosted.signup.agree.terms` | أوافق على شروط الخدمة وسياسة الخصوصية | I agree to the Terms of service and Privacy policy | הסכמה לתנאי השימוש ולמדיניות הפרטיות |
| `hosted.signup.agree.marketing` | أوافق على استلام رسائل تسويقية بالبريد الإلكتروني | I agree to receive marketing emails | הסכמה לקבלת דוא״ל שיווקי |
| `hosted.signup.optional` | اختياري | optional | אופציונלי |
| `hosted.signup.termsRequired` | ضع علامة للموافقة على شروط الخدمة وسياسة الخصوصية. | Tick to agree to the Terms of service and Privacy policy. | סמנו הסכמה לתנאי השימוש ולמדיניות הפרטיות. |

In the terms line, «شروط الخدمة» / "Terms of service" / «תנאי השימוש» and «سياسة الخصوصية» / "Privacy policy" / «מדיניות הפרטיות» are the links, each opening the exact version in a new tab (`termsHref`).

## Reused as shipped

Sign in (`hosted.auth.title`), Email, Password, Forgot your password, Create an account, Already have an account, Help (glossary: مساعدة / עזרה), Terms (landing footer: الشروط / תנאים), Continue on this device, the whole `hosted.signInCode.*` set (Send code, Resend code, wrong, expired, wait), the invalid-credentials and rate-limited messages, the passkey-failed message.

## Notes

1. **"Terms of use" is "Terms of service" in the product.** You wrote "terms of use"; the site and portal ship «شروط الخدمة» / Terms of service / תנאי השימוש. I kept the shipped name so the checkbox matches the page it links to. Say so if you want the English renamed on the site too.
2. **Button label.** The wireframe said «التالي» for Next where the old signup said «متابعة», because the glossary reserves «متابعة» for the brand. Hebrew signup is already הבא; English moves from Continue to Next.
3. **Second-model pass** (a GPT-family model): it suggested «رمز عبر البريد الإلكتروني» for the code button (taken: «البريد» alone can read as postal mail) and a rewrite of the required-terms message to «وافق على … للمتابعة». I kept the shipped «ضع علامة للموافقة» pattern with the privacy policy added, so one form says it one way.
4. **Checker:** `arabic_deslop.py --digits western` on the 9 new Arabic strings: 8 of 8 categories clean.
5. **Shipped but off-glossary, not touched here:** «المتابعة على هذا الجهاز» uses the brand word as a verb noun; Hebrew account title ships יצירת חשבון where the glossary says פתיחת חשבון. Both fall to the glossary sweep.

## Not verified

Not read in RTL on a device. The Hebrew nominal forms («הסכמה ל…») are gender-neutral by design but still need a Hebrew reader. No native review has happened.
