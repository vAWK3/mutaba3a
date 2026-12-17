# MUT-1883 copy (draft, for approval)

Status: approved by Basel 2026-12-17. Checker: 8/8 categories clean. Second-model pass: not run (labels only, no prose).

Changes from the first draft: the title is «الهوية التجارية» / Branding, because «ملف» is the glossary word for an MTB3A profile, so «ملف المصلحة» inside a profile's settings would read as the profile itself. Hebrew Invoicing follows the glossary (הפקת מסמכים). Brand colour is spelled out in full. importPending gains «مجددًا».

Layout B. Reused as they are: `hosted.malafat.item.{phone,email,website,logo,signature,stamp,footer}`, `hosted.malafat.missing`, `hosted.malafat.notSet`, the invoicing setup's existing step and letterhead labels. Glossary: business = مصلحة / עסק (Business); زبون for a business's customer.

| key (`hosted.brand.*`) | en | ar | he |
|---|---|---|---|
| title | Branding | الهوية التجارية | מיתוג |
| tab.identity | Identity | الهوية | זהות |
| tab.documents | Documents | المستندات | מסמכים |
| tab.mail | Mail | البريد | דואר |
| tab.invoicing | Invoicing | الفوترة | הפקת מסמכים |
| tabMissing (screen reader, dot) | Something is missing | ينقصه شيء | חסר משהו |
| next | Next: {item} | التالي: {item} | הבא: {item} |
| contact | Phone or email | الهاتف أو البريد | טלפון או אימייל |
| contactHint (under phone and email) | At least one | واحد على الأقل | לפחות אחד |
| brandColor | Brand colour | لون العلامة التجارية | צבע המותג |
| languages | Document languages | لغات المستندات | שפות המסמכים |
| locale.name | Name in {language} | الاسم بـ{language} | השם ב{language} |
| locale.address | Address in {language} | العنوان بـ{language} | הכתובת ב{language} |
| locale.tagline | Tagline | سطر تعريفي | שורת תיאור |
| identityFromBusiness (row linking to Business details) | Name, type and number | الاسم والنوع والرقم | שם, סוג ומספר |
| edit | Edit | تعديل | עריכה |
| disclaimer | Disclaimer | إخلاء المسؤولية | הסתייגות |
| replyTo | Replies go to | الردود تصل إلى | תשובות יגיעו אל |
| social.linkedin | LinkedIn | LinkedIn | LinkedIn |
| social.instagram | Instagram | Instagram | Instagram |
| social.facebook | Facebook | Facebook | Facebook |
| social.x | X | X | X |
| save | Save | حفظ | שמירה |
| saved | Saved | حُفظ | נשמר |
| importPending | Updating from Malafat. Try again in a few minutes. | جارٍ النقل من Malafat. حاول مجددًا بعد دقائق. | מעדכנים מ-Malafat. נסו שוב בעוד כמה דקות. |
| readOnly (Bookkeeper) | Only a partner can edit | التعديل للشريك فقط | רק שותף יכול לערוך |
| `hosted.malafat.fixHere` (MTB3A fix button) | Complete | أكمِل | להשלמה |

Phone (`mutaba3a-flutter`, ARB): `invoicingFixInMtb3a` en “Complete in MTB3A” · ar «أكمِل في متابعة» · he «להשלמה ב-מתאבעה».
Phone: `invoicingItemContact` en “Phone or email” · ar «الهاتف أو البريد» · he «טלפון או אימייל».

Basel approved "Phone or email" (portal and phone) on 2026-12-17, after the contact rule became phone or email.
