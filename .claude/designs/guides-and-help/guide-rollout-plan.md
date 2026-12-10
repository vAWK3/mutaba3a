# Guide rollout plan: what goes where, and when (MUT-672, draft 2026-12-06)

For Basel's decision. Nothing here is published. The guide engine has no publish date: a guide goes live when its file is merged into `src/content/guides/` in a release, so "scheduling" means choosing which release carries it. Dates stay blank until you set them.

## The four gates (every guide passes them in order)

| Gate | What | Who | Blocks |
|---|---|---|---|
| A. Copy | MUT-673 copy deck signed off (Arabic read by a native speaker). **Signed by Basel 2026-12-07**; business word «العمل», guides for business owners only | Basel | publishing any guide (open for each new draft's own wording) |
| B. Art | Scenes drawn and delivered (`-rtl` twins) | Claude Design | promotion (a test refuses an undrawn scene) |
| C. Feature live | The feature is switched on and released on the surface where the guide shows | release | that surface only |
| D. Hebrew | MUT-689 approved copy | Basel, lawyer | Hebrew only; ar and en go without it |

## The guides

`Surfaces` is what the file says now; `Phone?` is the decision for the MUT-677 bundle.

| Guide | State | Surfaces now | Phone? | Art | Gate still open | Rides with |
|---|---|---|---|---|---|---|
| tax-authority | live | portal, phone, web | yes (already) | drawn | A (copy refresh) | MUT-677 phone release |
| issue-first-invoice | live | portal, web | **yes, add `phone`** | drawn | A | MUT-677 phone release (invoice income entry) |
| accountant-access | live | portal, web | **yes, add `phone`** | drawn | A | MUT-677 phone release |
| record-income-and-expenses | **live** (MUT-672 branch, 2026-12-07) | portal, phone, web | yes | drawn | A | MUT-677 phone release |
| owed-and-payments | **live** (MUT-672 branch, 2026-12-07) | portal, phone, web | yes | drawn | A | same as above |
| scan-a-receipt | **live** (MUT-672 branch, 2026-12-07) | phone, web | **held for MUT-681** | drawn | A, 681 | with MUT-681 |
| share-a-bank-text | **live** (MUT-672 branch, 2026-12-07) | phone, web | **held for MUT-681** | drawn | A, 681 | with MUT-681 |
| connect-claude | **live** (MUT-672 branch, 2026-12-07) | portal, web (on request) | no | drawn | A, copy for MUT-680 | next web release |
| receipts-by-email | **live** (MUT-672 branch, 2026-12-07) | portal, web (on request) | no (no phone screen) | drawn | A, C (stage 1: granted per person) | web release after stage 2 or 3 opens it |
| add-a-co-owner | **live** (MUT-672 branch, 2026-12-07) | portal, web | no (not checked on phone) | drawn | A | next web release |
| share-your-partner-link | draft | portal | no | **to order** (brief 2) | A, B | when partners are onboarded; never a public page |
| create-your-account-on-the-phone | **live** (MUT-672 branch, 2026-12-07) | phone, web | **no: change to `web` only** | drawn | A, C (phone 0.6.0 unreleased), account fields unverified | web release after phone 0.6.0 ships |
| books-check-after-upload (MUT-1380) | **live** (MUT-672 branch, 2026-12-07) | portal, phone, web | yes | drawn | A, C (Books check live) | MUT-677 phone release or the next |
| convert-between-currencies (MUT-1381) | **live** (MUT-672 branch, 2026-12-07) | phone, portal, web | yes (Convert sheet on Capture) | drawn | A, B | next phone and web release |
| see-what-you-kept (MUT-1382) | **live** (MUT-672 branch, 2026-12-07) | phone, portal, web | yes (Reports tab) | drawn | A, B | next phone and web release |
| see-where-your-money-went (MUT-1382) | **live** (MUT-672 branch, 2026-12-07) | portal, web | no (phone rows open Recent, not a profile report) | drawn | A, B | next web release |
| invoices-issued-elsewhere (MUT-1383) | **live** (MUT-672 branch, 2026-12-07) | portal, web (on request) | no (no phone inbox) | drawn | A, B, C (invoice inbox granted per person) | web release when the inbox opens wider |

Why sign-up is web only: a phone guide opens from a screen after sign-in, so a person creating an account has no way to open it.

**Phone bundle for the release after the one in prep: 5 guides** (tax-authority, issue-first-invoice, accountant-access, record-income-and-expenses, owed-and-payments). Scan and bank text join when MUT-681 lands (Basel, 2026-12-06).

## Order of work

1. **Now:** copy deck sign-off (gate A). Without it nothing publishes. Send brief 1 (record, owed) to Claude Design first: it is on the phone release's path.
2. **Phone release after the one in prep:** MUT-677 build, the bundle of 5, `phone` added to the two live guide files (a published-page edit: yours to approve).
3. **Next web release:** connect-claude, add-a-co-owner (when art is back).
4. **Later, by trigger not date:** receipts-by-email when it opens beyond stage 1; share-your-partner-link when partners join; the phone sign-up page after phone 0.6.0; scan and bank text with MUT-681; bank statements once MUT-793 makes them visible (no guide yet).

## Copy review (slopmonster, 2026-12-06)

Checker: the English text of all 12 guides scores **5/5**. The copy deck as a whole scores 4/5 (semicolon-heavy, 16): that is its planning prose, not the guide copy. The second-model pass **did not run**: no rival model CLI (codex or gemini) is installed here. Arabic and Hebrew are not covered by the checker rules; the by-hand review is below and a native read is still required.

Editorial findings, none yet applied:

1. **tax-authority (live) contradicts itself.** The lead says "Connect once and MTB3A gets it for you", the note says "Reconnect every 90 days". Suggested lead: "Some invoices need an allocation number from the Tax Authority. Connect and MTB3A requests it for you." Arabic: «اربط وتطلب لك «متابعة» الرقم.» Editing a live file needs your yes.
2. **accountant-access (live): no change needed.** I first read it against the stale deck. The live step 3 already says "They see this profile's expenses, income and receipts", which matches the lead.
3. **Steps with more than one action** broke the MUT-673 rule "one action per step". **Applied 2026-12-07 (Basel approved):** a required action is its own step, an optional or "only if" action is the note (README step 2). scan-a-receipt now has 4 steps, receipts-by-email 3, create-your-account-on-the-phone 4, record-income-and-expenses and connect-claude keep 4 with shorter steps. The art for the split guides was drawn to match (branch `feature/mut-672-guide-art`).
4. The invoice guide's lead ("Issue your first document from MTB3A") is already narrowed, so the deck's old "tax invoice, receipt or credit note" claim for every dealer is gone from the live file; the deck itself is stale there.
5. Business word settled 2026-12-07: «العمل» (never «المصلحة»). Still open from the deck: the Tax Authority source URL.

## Arabic review (by hand, 2026-12-06)

The checker cannot read Arabic, so every Arabic line of the 12 guides was read against the same principles: Modern Standard Arabic, no dialect, one plain idea per sentence, no calques from the English, and every quoted label identical to the app's own string (checked against `ar.json`). The second-model pass did not run; a native read is still required.

Applied:
- **tax-authority lead:** «اربط ملفك بها وستطلب «متابعة» الرقم نيابةً عنك» replaces the calque «تحصل «متابعة» عليه لك» and removes the "once" contradiction (English and Hebrew changed the same way).
- **accountant-access note:** «ينزّل لك … في ملف مضغوط», «ويتيح … مشاركة فترة», «فأرسله في رسالة منفصلة» replace «يعطيك … zip», «ويشارك … فترة» and «بشكل منفصل».
- **add-a-co-owner step 2:** the press was missing («ثم «إرسال الدعوة»» now «ثم اضغط «إرسال الدعوة»»).
- **receipts-by-email:** step 2 untangled; «فتنتظر الرسالة» became «فتبقى الرسالة بانتظار»; the closing line reads naturally.
- **record-income-and-expenses:** «وإن أخطأت فاضغط «تراجع»» replaces the stiff «وإن ظهرت «تراجع»».
- **share-your-partner-link:** the status words now match the labels («مسجَّل», not «سجّل»); step 3 names the choice.
- **create-your-account-on-the-phone:** the note no longer says «التسجيل» twice in two senses.

Left as the app writes it, on purpose: «مدفوع جزئياً» and «دفاتر العملاء» (the app's spelling), and «ربط Claude» sentences copied from the app's own text.

Business word settled 2026-12-07: «العمل». Still open for a native reader: whether «يقرأ «متابعة»» (masculine brand) should stay.
