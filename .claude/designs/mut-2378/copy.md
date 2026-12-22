# MUT-2378 · Copy (draft)

**Status:** DRAFT. Basel approves it with the wireframe pick (Epic Inbox, MUT-2378). Arabic and Hebrew still need a native review.

Passes, 2026-12-22: `arabic-copy-pass` (product UI row), checker 8 of 8 clean on the new Arabic strings; `slopmonster` checker 5/5 on the English. The second-model pass was not run: no other model's CLI on this Mac.

| Key (proposed) | ar | en | he | Used in |
|---|---|---|---|---|
| `hosted.signup.ask.title` | لا تفوّت جديد MTB3A وعروضه | Don’t miss our news and offers | לא לפספס חידושים ומבצעים | with offers |
| `hosted.signup.ask.titleNews` | لا تفوّت جديد MTB3A | Don’t miss what’s new in MTB3A | לא לפספס את החידושים של MTB3A | news only |
| `hosted.signup.ask.news` | ميزات جديدة، مرة في الشهر | New features, once a month | תכונות חדשות, פעם בחודש | all |
| `hosted.signup.ask.offers` | عروض على برامج الاشتراك | Offers on plans | מבצעים על מסלולים | with offers |
| `hosted.signup.ask.to` | رسائل تسويقية إلى {email} | Marketing emails to {email} | דוא״ל שיווקי אל {email} | A, C |
| `hosted.signup.ask.yes` | نعم، أرسلوها إليّ | Yes, email me | כן, שלחו לי | A, C |
| `hosted.signup.ask.no` | لا، شكرًا | No thanks | לא תודה | A, C |
| `hosted.signup.ask.saveFailed` | تعذّر الحفظ. فعّل «أخبار المنتج» من الإعدادات. | Couldn’t save. Turn on Product news in Settings. | השמירה לא הצליחה. הפעילו את ״חדשות המוצר״ בהגדרות. | all |

B reuses the shipped `hosted.signup.agree.marketing` and `hosted.signup.submit` (Next).

1. Only one title ships, depending on Basel's answer about offers. The offers row ships only with a yes.
2. "Once a month" is the shipped wording of the Product news switch. It is a ceiling: Basel sends each issue by hand.
3. The "Marketing emails to …" line names the kind of mail and the address, so the yes is explicit.
4. The decline is "No thanks", not "Not now": the screen never comes back. It doesn't shame (NN/g).
5. «متابعة» is avoided (it is the brand name, G10). «برامج الاشتراك» and «מסלולים» are the glossary's words.
