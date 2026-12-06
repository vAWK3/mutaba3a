# Guide rollout plan: what goes where, and when (MUT-672, draft 2026-12-06)

For Basel's decision. Nothing here is published. The guide engine has no publish date: a guide goes live when its file is merged into `src/content/guides/` in a release, so "scheduling" means choosing which release carries it. Dates stay blank until you set them.

## The four gates (every guide passes them in order)

| Gate | What | Who | Blocks |
|---|---|---|---|
| A. Copy | MUT-673 copy deck signed off (Arabic read by a native speaker) | Basel | publishing any guide |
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
| record-income-and-expenses | draft | portal, phone, web | yes | **to order** (brief 1) | A, B | MUT-677 phone release if art lands, else the next |
| owed-and-payments | draft | portal, phone, web | yes | **to order** (brief 1) | A, B | same as above |
| scan-a-receipt | draft | phone, web | **held for MUT-681** | drawn | A, 681 | with MUT-681 |
| share-a-bank-text | draft | phone, web | **held for MUT-681** | drawn | A, 681 | with MUT-681 |
| connect-claude | draft | portal, web (on request) | no | drawn | A, copy for MUT-680 | next web release |
| receipts-by-email | draft | portal, web (on request) | no (no phone screen) | **to order** (brief 2) | A, B, C (stage 1: granted per person) | web release after stage 2 or 3 opens it |
| add-a-co-owner | draft | portal, web | no (not checked on phone) | **to order** (brief 2) | A, B | next web release |
| share-your-partner-link | draft | portal | no | **to order** (brief 2) | A, B | when partners are onboarded; never a public page |
| create-your-account-on-the-phone | draft | phone, web | **no: change to `web` only** | **to order** (brief 2) | A, B, C (phone 0.6.0 unreleased), account fields unverified | web release after phone 0.6.0 ships |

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
3. **Steps with more than one action** break the MUT-673 rule "one action per step": receipts-by-email step 2 (four actions), scan-a-receipt step 3, record-income-and-expenses step 4, connect-claude step 4, create-your-account-on-the-phone step 3 (two paths). Split the step, or move the second action to the note. This changes the scene count, so decide before the art is ordered.
4. The invoice guide's lead ("Issue your first document from MTB3A") is already narrowed, so the deck's old "tax invoice, receipt or credit note" claim for every dealer is gone from the live file; the deck itself is stale there.
5. Open from the deck, unchanged: business word «المصلحة» or «العمل», and the Tax Authority source URL.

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

Still open for a native reader: the business word («المصلحة» or «العمل»), and whether «يقرأ «متابعة»» (masculine brand) should stay.
