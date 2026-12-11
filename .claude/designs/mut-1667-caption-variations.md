# MUT-1667 store screenshot captions: copy pass (Arabic + English)

## Round 2 (2026-12-11): V4 + share-first

**Status: DRAFT, pending Basel.** Arabic is a draft until Basel or a native reviewer approves it. Basel's brief: V4 (the person whose accountant chases them), every frame gives the owner a benefit of their own, lead with "You rarely need to log. You just share.", fast and convenient, no "in Arabic", 2-5 words, no "freelancer" / "starting" / country / "AI" / jargon. "A human answers" approved.

### Share routes that exist today (checked in code, read-only)

| Route | iOS | Android | Web portal |
|---|---|---|---|
| Share sheet: images and PDFs, up to 10 at once | Yes: `ios/ShareExtension` (`com.apple.share-services`, images and files max 10) | Yes: `ShareReceiverActivity`, `SEND` + `SEND_MULTIPLE` (image/*, application/pdf) | n/a |
| Shared files land as receipts, or as "invoices I issued" when a profile issues invoices | Yes: `share_file_router.dart`, share-kind step («إيصالات مصاريف» / «فواتير أصدرتُها») | Yes, same code | n/a |
| Share text (bank or payment message) → amount and currency pre-filled, on device, then Save | Yes: `share_text_parser.dart` (MUT-72) | Yes (`SEND` text/plain) | n/a |
| Forward receipts by email to `receipts@mtb3a.cloud` from verified sender addresses | Yes (receipts tab strip, settings tile) | Yes | Yes |
| Scan with the camera | Yes | Yes | n/a (upload) |
| Siri / voice logging ("Log an expense in MTB3A", "I got paid in MTB3A") | Yes: App Shortcuts in `ios/CaptureIntents` | **No** | No |
| Bank statement PDF upload | Yes (Files) | Yes | Yes (`StatementsPage`) |
| Drop or pick receipt files | n/a | n/a | Yes (`ReceiptDropZone`, `ReceiptPickButton`), plus invoices issued elsewhere (`InvoiceDropStrip`) |
| Accountant access | Yes (Settings › «المحاسب») | Yes | Yes |

Limits a caption must not hide: receipts by email is for paid plans only (Starter gets "See plans", `EMAIL_RECEIPT_PLANS`, behind the `email_receipts` switch). There is **one** shared address, not one per profile. Siri is iPhone only. A shared receipt is read and may still wait in «للمراجعة», so "Done" means filed, not checked. Receipt reading is not reliable enough to promise filled-in fields (prod baseline 2026-12-02: amount 42%, date 61%), so no caption says "filled in" or "we read it".

### A. "Share it. Done." (recommended)

| # | Screen | ar | en | Owner's benefit |
|---|---|---|---|---|
| 1 | Share sheet with MTB3A, from Photos or a chat | شاركه. انتهى. | Share it. Done. | No typing: the receipt is filed from where it already is. |
| 2 | Shared receipts review (several files) | 10 إيصالات في مشاركة واحدة. | Ten receipts, one share. | A week's receipts in one go. |
| 3 | Receipts by email sheet | حوّله بالبريد. حُفظ. | Forward the email. Filed. | Emailed receipts stop getting lost in the inbox. Paid plans only. |
| 4 | «بلا إيصال» list | النواقص أمامك. | See what's missing. | Nothing slips past; no expense left without its receipt. |
| 5 | Issued tax invoice, sent by email | فاتورة ضريبية تُرسل من هاتفك. | Tax invoice, sent from your phone. | Invoice out on the spot, paid sooner. FLAG: allocation numbers (MUT-566) on the screenshot build. |
| 6 | Accountant access | محاسبك يراه فورًا. | Your accountant sees it too. | No month-end bundle to gather and send. |

### B. "Your accountant has it already" (V4 spine, share in frame 2)

| # | Screen | ar | en | Owner's benefit |
|---|---|---|---|---|
| 1 | Accountant access | افتح دفاترك لمحاسبك. | Let your accountant in. | No more folders, calls or reminders from the accountant. |
| 2 | Share sheet with MTB3A | شاركه مرة. محاسبك يراه. | Share it. They see it. | One step, done once; nothing to forward again. |
| 3 | «للمراجعة», empty | آخر الشهر بلا بحث. | No more month-end hunt. | Evenings back at month end. |
| 4 | «بلا إيصال», empty | لا إيصال ناقص. | Nothing missing. | No unclaimed expense, money kept. |
| 5 | Tax invoice | فواتير ضريبية جاهزة للمحاسب. | Tax invoices, ready to file. | Invoices are right the first time. Same MUT-566 flag. |
| 6 | Portal | الأرقام نفسها على الهاتف والويب. | Same numbers, phone and web. | Work from either; nothing to copy across. |

### C. The owner's month

| # | Screen | ar | en | Owner's benefit |
|---|---|---|---|---|
| 1 | Issue invoice on the phone | أصدر الفاتورة قبل أن تغادر. | Invoice out before you leave. | Billed while the job is fresh. |
| 2 | Owed | من دفع، ومن لم يدفع. | Who paid. Who hasn't. | Knows whom to call. |
| 3 | Share sheet with MTB3A | إيصال؟ شاركه فقط. | Receipt? Just share it. | No typing. |
| 4 | Capture opened from a shared bank message | رسالة البنك؟ شاركها. | Bank text? Share it. | The amount comes from the message; one Save. |
| 5 | «للمراجعة», empty | آخر الشهر بلا ضغط. | Month end, no panic. | Nothing piled up. |
| 6 | Support desk | يجيبك إنسان. | A human answers. | Help from a person, not a bot. |

### iOS subtitle and promotional text (for A)

| Field | ar | en |
|---|---|---|
| Subtitle (30) | شاركه. لا داعي للكتابة. (23) | Share it. Skip the typing. (26) |
| Promotional text (170) | شارك الإيصال من أي تطبيق أو حوّله بالبريد، فيُحفظ. أرسل فواتير ضريبية من هاتفك، واعرف من دفع، وافتح دفاترك لمحاسبك. ويجيبك إنسان. (129) | Share a receipt from any app, or forward the email, and it's filed. Send tax invoices from your phone, see who paid, and let your accountant in. A human answers. (161) |

### Checks (2026-12-11)
- English: `slopmonster` checker 5/5 clean. Second model pass **not completed** (no codex or gemini CLI installed).
- Arabic: `arabic_deslop.py --digits western` 8/8 clean on all 20 strings. The damma in «حُفظ» and «تُرسل» is kept so they don't read as imperatives. Second model pass **not completed**.
- Dropped this round: "Amount and date, filled in." (reading accuracy doesn't support it), "Share the message. Amount's in." (the parser may find no amount).

---

## Round 1

**Status: DRAFT, pending Basel.** Arabic is a draft until Basel or a native reviewer approves it (`docs/i18n/arabic-copy.md`). Source: Part 3 of `mut-1667-voice-of-customer-and-gtm.md`.

Listing order: ar-SA first, en-GB second, Hebrew later. Arabic is written as Arabic (MSA, masculine singular address as in the app UI), not translated. App terms match the UI: «بلا إيصال», «للمراجعة», «فاتورة ضريبية», «المحاسب», customers «زبائن/زبون», an accountant's clients «عملاء» (portal «دفاتر العملاء»).

Checks run (2026-12-11):
- English: `slopmonster` checker 5/5 clean. Second model pass **not completed** (no rival CLI installed).
- Arabic: `arabic_deslop.py --digits western` 7/8 clean; the one hit is the damma in «سُجّل» (V5 frame 4), kept on purpose: without it the word reads as the imperative «سجّل». Second model pass **not completed**.

## V1 Receipts first

| Frame | Screen shown | ar | en | Note |
|---|---|---|---|---|
| 1 | Receipt scan | صوّره. انتهى. | Snap it. Done. | Hook. True: the photo is read. |
| 2 | Without receipt list | كل مصروف بلا إيصال، أمامك. | Missing receipts, flagged. | Was "Lost receipts? Not anymore." The app flags what's missing; it doesn't stop receipts getting lost. |
| 3 | Receipts by email | حوّله بالبريد. حُفظ. | Forward it. Filed. | |
| 4 | Expenses, totals per currency | مجموع لكل عملة. | Totals in every currency. | Was "Every expense counted." Now names the real feature. |
| 5 | To review, empty | لا شيء للمراجعة. | Nothing left to review. | Was "Month end, already sorted." Uses the UI label. |
| 6 | Accountant access | محاسبك يراه أيضًا. | Your accountant has it. | |

## V2 Invoice first

| Frame | Screen shown | ar | en | Note |
|---|---|---|---|---|
| 1 | Issue invoice on the phone | أصدر الفاتورة قبل أن تغادر. | Invoice before you leave. | Hook. |
| 2 | Tax invoice document | فاتورة ضريبية من هاتفك. | Tax invoices from your phone. | Was "Real tax invoices. Phone only." "Real" dropped. FLAG: confirm allocation numbers (MUT-566) on the build the screenshots come from. |
| 3 | Issue + send | لا حاجة إلى حاسوب. | No laptop needed. | Was "No laptop. Ever." "Ever" clashed with the web portal. |
| 4 | Email on issue | تصل زبونك فور إصدارها. | Emailed the moment you issue. | |
| 5 | Owed | من لم يدفع بعد؟ | Who still owes you? | |
| 6 | Record payment | دفع؟ سجّل الدفعة. | Paid? Mark it. | Was "Paid? Two taps." The tap count is unverified. |

## V3 Accountant angle (accountant ads, partner page)

| Frame | Screen shown | ar | en | Note |
|---|---|---|---|---|
| 1 | Client desk | توقّف عن ملاحقة الإيصالات. | Stop chasing receipts. | Hook. |
| 2 | A client's documents in the desk | عميلك يصوّر. أنت ترى. | Clients snap. You see it. | «عميل» = an accountant's client. |
| 3 | Without receipt / books check | النواقص ظاهرة أمامك. | Missing? Already flagged. | |
| 4 | Client books list | دفاتر عملائك في مكان واحد. | Every client, one desk. | Arabic follows the portal's «دفاتر العملاء». |
| 5 | Accountant-given trial | امنح عملاءك تجربة مجانية. | Give clients a free trial. | FLAG: MUT-1351 merged; `accountant_trials` turns on with the next release deploy. Use only after that. |
| 6 | Portal (desk on the web) | الدفاتر نفسها على الهاتف والويب. | Same books, phone and web. | Replaces "Exports your office uses." (dropped: the חשבשבת export, MUT-1629, is not shipped). |

## V4 The client's side of the accountant

| Frame | Screen shown | ar | en | Note |
|---|---|---|---|---|
| 1 | Accountant access | افتح دفاترك لمحاسبك. | Let your accountant in. | Was "Your accountant will thank you." Promised someone else's reaction and read as sarcasm in Arabic. |
| 2 | To review | آخر الشهر بلا بحث. | No more month-end hunt. | |
| 3 | Receipt reaches the accountant | صوّر مرة. محاسبك يراه. | Snap once. They see it. | |
| 4 | Without receipt, empty | لا إيصال ناقص. | Nothing missing. | |
| 5 | Tax invoice | فواتير ضريبية جاهزة للمحاسب. | Tax invoices, ready to file. | Arabic avoids the filing term («تقديم»). |
| 6 | Portal | الأرقام نفسها على الهاتف والويب. | Same numbers, phone and web. | |

## V5 Plain and fast (broad ad)

| Frame | Screen shown | ar | en | Note |
|---|---|---|---|---|
| 1 | Home: Receipts & to-dos | وداعًا للأوراق. | Paperwork? Gone. | Hook. Arabic avoids the colloquial «الورق؟ خلص.» |
| 2 | Scan | صوّره، ونقرؤه لك. | Snap it. We read it. | Was "One tap per receipt." Tap count unverified. |
| 3 | Issue | فاتورة ضريبية فورًا. | Tax invoices on the spot. | Was "Tax invoice in seconds." Timing unverified on a real device. Same MUT-566 flag as V2.2. |
| 4 | Voice / Siri capture | قل المصروف. سُجّل. | Say it. Logged. | Replaces "No accounting words." (a weak claim to screenshot). Siri is iOS only: use the in-app voice screen on Android. |
| 5 | Support desk | يجيبك إنسان. | A human answers. | FLAG: true today (human support desk in the app). Keep only if Basel commits to answering. |
| 6 | Starter plan | استخدمه مجانًا. | Use it free. | Was "Free to begin." (too close to "starting"). FLAG: Starter has hard caps; the listing must not imply unlimited. |

## Dropped

- V3.6 "Exports your office uses.": the חשבשבת export (MUT-1629) isn't shipped.
- V5.4 "No accounting words.": replaced by the voice frame. The claim was soft and hard to show in a screenshot.
