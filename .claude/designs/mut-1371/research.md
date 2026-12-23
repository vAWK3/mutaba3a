# MUT-1371 Receipts and documents library follow-ups: Research (epic-ops planner, 2026-12-23)

Serves the three wireframed moments of the Shape (`shape.md`):

1. **Delete junk from To review**: one on its review page, several from a gallery selection.
2. **Download a period's Documents zip** for the accountant (portal and phone), and when it is big, **prepare it in
   the background** and hand it over when ready.
3. **A refused bulk download** keeps the selection so the person trims and retries.

Plus, briefly: filing a scan onto an expense that already exists, and gallery cards that turn from Reading… to read
without a reload.

**How this was checked.** No product was signed up to or opened logged-in. "Help (fetched)" means the vendor's own
help page was read on 2026-12-23. "Third-party" means community threads, review sites or blog guides; treat their
numbers as unconfirmed. Nothing below was verified in a live product UI.

---

## 1. The person's life

**The owner at the desk, end of week or month.** A freelancer or small-firm owner (a plumber in Nazareth, a
designer in Ramallah, a two-person practice in Haifa) sits at the laptop with coffee and 20–60 scans that piled up
in To review: photos taken in the car, PDFs forwarded from Gmail, the odd WhatsApp screenshot. They're working in
a batch. They want To review at zero, or at least at "only real work". Interruptions are phone calls and customers.
They leave halfway and come back the next evening.

- Junk is common and recognisable at a glance: the same receipt photographed twice, a blurred shot retaken, a
  restaurant menu, a screenshot of a bank SMS, a supplier's price list. They know it's junk from the thumbnail
  before the reader has finished.
- Today on the portal they **can't delete it**, so they leave it (the To review count stops meaning anything), or
  they file it somewhere wrong to get it out of sight. The phone already deletes with Undo (MUT-1327), so the
  portal feels broken next to it.
- The cost of a wrong delete is real but small and immediate: they notice in the next second ("no, that was the
  fuel one"). They don't notice a week later. That's an undo moment, not a confirm moment.

**The accountant hand-off, monthly or bi-monthly (VAT period).** In Israel the VAT report is monthly or
bi-monthly. Around the 10th–15th the accountant asks "send me everything for November". Today people:

- Forward dozens of emails, send WhatsApp photos one by one, hand over a paper envelope, or give the accountant a
  login (Morning has an accountant role for exactly this).
- On MTB3A they download the receipts zip on the portal and, separately, export issued invoices. The phone
  already gives one Documents zip, so two surfaces give two different answers.
- What they want is **one file, named by period, that they attach to an email or WhatsApp**. A big month (a
  contractor with 300+ papers) hits the request limit, so the download breaks halfway with no explanation, and they
  don't know whether the file they got is complete.

**The phone user.** They download on the phone mainly to share at once (share sheet → WhatsApp / Mail / Drive).
They won't keep the app open for minutes. If preparing takes long they lock the phone. They expect a notification
or to find the file waiting when they come back.

**The trimmer.** They selected 260 receipts for a quarter and got refused (over 200 / 500 MB). Today the selection
is thrown away, so they have to pick everything again. What they want: stay where they were, see how far over
they are, drop a month or a few big PDFs, try again.

---

## 2. Similar apps

### 2.1 Dext (formerly Receipt Bank): Costs inbox

- **Flow (delete).** Inbox list with checkboxes → select one or more → **Actions** menu → Archive or Delete. Deleted
  items leave the inbox but stay on record: they can be found and restored from **Submission history**. Archive is
  a separate "keep but hide" bucket (published / added to a claim / archived manually). Help (fetched for
  inbox/archive; delete-restore from search snippet of help.dext.com).
- **Processing state.** Scans still being read sit in a separate **Processing** section showing an estimated time
  remaining, not mixed into the inbox. Help (fetched).
- **Claims delete.** Deleting an expense claim asks you to click Delete again (confirm), and the claim can't be
  restored; its items fall back to the inbox. Help (fetched).
- **Duplicates.** Has a duplicate detector with a "Review duplicate" setting that keeps suspected duplicates visible
  instead of removing them.
- **Reviewers.** Praise: accurate reading, time saved. Complain: duplicate handling (marks real ones as dupes, or
  misses them), slow with large batches (one Capterra reviewer's 500-receipt import dropped and had to restart),
  slow support. Third-party (Capterra, Trustpilot, Software Advice, Xero App Store).
- Links: help.dext.com/en/articles/105789-the-costs-inbox · help.dext.com/en/articles/416742 · capterra.com/p/160189/Dext/reviews/

**Take-away:** the delete action sits in the same Actions place as the other bulk actions; deleted is not
immediately gone. Separating Processing from Ready keeps the inbox count honest.

### 2.2 Expensify (New Expensify): Spend → Download receipts

- **Flow (bulk download).** Spend → Expenses or Reports → tick items (or the header checkbox for all) → selection
  bar → **Download receipts** → a **status window** appears while the receipts are gathered into one ZIP → the
  download starts by itself; if it doesn't, **Download file**. Alternative in the same window: **Send me the file
  when it's ready**, which delivers it as a Concierge chat message. Help (fetched).
- **Leave and come back.** If you refresh or reopen Expensify, the status window comes back with the current
  status, unless you chose the Concierge route. Help (fetched).
- **Partial / empty.** "No receipts to download" when none of the selected items has one. If some receipts fail,
  the zip still holds the rest. Deleted expenses are left out. eReceipts and map receipts aren't included. Help
  (fetched + search snippet).
- **Limits / expiry.** Not stated in the help.
- Link: help.expensify.com/articles/new-expensify/reports-and-expenses/Search-and-Download-Expenses

**Take-away:** the closest match to moment 2. Preparing is in place, it **survives a refresh**, and the person
chooses up front between "wait here" and "send it to me".

### 2.3 QuickBooks Online: Receipts ("For review")

- **Flow (delete).** Transactions → Receipts → **For review** tab. Tick several → batch actions **Confirm selected /
  Review selected / Delete selected**. One at a time: Action dropdown on the row → Delete. Third-party (Teachucomp
  guide, Intuit Community answers). The current Intuit help page wasn't found.
- **Flow (match existing).** Opening a receipt in For review offers **Match** when QuickBooks finds an existing
  transaction with the same amount/date/payee, otherwise Create. Matching attaches the image to the existing
  record "to prevent duplicate entries". Help (Intuit "Match transactions" article, search snippet) + community.
- **Reviewers / community.** Users often can't find where to delete uploaded receipts. When QuickBooks suspects a
  duplicate it may leave **delete as the only option**, which people find confusing. Matches sometimes fail on
  small amount differences. Third-party (Intuit Community).
- Links: quickbooks.intuit.com/learn-support/en-us/help-article/bank-transactions/match-transactions-quickbooks-online/L0MF3Fn6y_US_en_US
  · teachucomp.com/how-to-upload-receipts-and-bills-in-quickbooks-online/

**Take-away:** Delete as one of the batch actions beside Confirm/Review, the same row as the "do something with
it" verbs. Match-before-create is the anti-duplicate pattern (MTB3A's Link to… / Matches already does this).
Avoid: hiding delete so deep that users ask the community where it is.

### 2.4 Hubdoc / Xero Files

- **Hubdoc download.** No whole-account bulk download. You download **one folder at a time** (folder → arrow →
  Download All Files). The zip keeps Hubdoc's folder structure. Files Xero holds directly aren't in it, and files
  over 3 MB published to Xero appear there as links. Third-party (allattached.com, pulsify guides).
- **Xero Files.** Files library: select with checkboxes → download. There's no "download all attachments"; Xero's
  community manager said bulk export "isn't in our plans" (Nov 2025, reported). Third-party vendors (Unapprove,
  Atesen) fill the gap by splitting exports into parts of ≤ 200 files / 300 MB. Third-party.
- **Hubdoc delete.** Has its own Xero Central topic. Deletion is permanent (guide warns to export first). Users ask
  on Xero's ideas forum for **bulk** edit/archive, which shows single-item actions only today. Third-party.
- Links: central.xero.com/s/topic/0TO3m000001DtP9GAK · productideas.xero.com (bulk archive / bulk export ideas)

**Take-away (avoid):** making the accountant hand-off depend on per-folder downloads or a third-party tool. Users
of the market leader are asking for exactly the one-file period zip MTB3A is building.

### 2.5 Zoho Expense: Unreported expenses / receipts

- **Delete.** Unreported Expenses tab → row **More** → Delete, or select several → **More** at the top → Delete.
  Deleted expenses can't be retrieved (help states it). Help (zoho.com/us/expense/help, search snippet).
- **Download.** Select expenses → **Download Receipts** in the top pane. Report-level export of receipts as a ZIP is
  for admins only. Help (search snippet).
- **Autoscan.** Receipts forwarded by email or uploaded are scanned and become draft expenses. Help.
- Links: zoho.com/us/expense/help/expenses/managing-expenses/ · zoho.com/us/expense/help/reports/managing-reports/

**Take-away:** bulk delete lives under an overflow ("More") in the selection header, permanent without undo. A
weaker pattern than an undo toast for a library where mistakes happen at speed.

### 2.6 Morning / Green Invoice (חשבונית ירוקה): the Israeli reference

- **Flow (backup zip).** Incomes → Income documents (or Management documents) → button **"גיבוי והורדת מסמכים"**
  top-left → form: date range, document type, client (empty = all), **email address for the link** → **"גיבוי"**.
  When collection finishes, a link to a ZIP is emailed. **Downloading needs a login.** Best plan and up can send the
  backup to Google Drive. To give the accountant the zip: download it, then email it yourself. Help (fetched).
- **Accountant routes.** An accountant permission (view income/expenses, upload/approve expenses). Reports
  (expenses, income, P&L, VAT, advances) can be scheduled to go to the accountant on a fixed date. Help /
  store listing (search snippet).
- **Not stated.** Link expiry, size limit, any in-app progress. The only feedback is the email.
- Links: greeninvoice.co.il/help-center/invoices-backup/ · greeninvoice.co.il/magazine/permissions/

**Take-away:** Israeli users already know "prepare, then a link arrives by email, and the link needs your login".
That's the right security posture for a zip of tax papers. Weakness to avoid: the person gets no in-app sign that
it's on its way, and email is the only channel.

### 2.7 Google Photos / Drive / Takeout: best in class for both moments

- **Photos delete.** Long-press → select more → **Trash** (bottom bar). The item goes to Trash and stays recoverable
  **30 days** (help fetched 2026-12-23; older third-party guides still say 60). A brief **Undo** snackbar
  follows the delete on mobile (third-party). "Delete permanently" is asked for only when the item would skip
  Trash. Help (fetched) + third-party.
- **Drive multi-download.** Select → Download → a panel at the **bottom corner** says the files are being zipped
  (preparing), then the browser download starts. Big selections are **split into ~2 GB zips**. Closing the tab
  during zipping can lose it (users report "Leave site?" prompts and lost zips). Third-party (forums, blogs); the
  Drive help page doesn't describe it.
- **Takeout (background archive).** Choose what → **Create export** → "a few minutes to a few days" → **email
  when ready** ("Your Google data download is ready") with **Download archive** → also listed on the Takeout
  page → **expires after about 7 days**, **5 downloads** per archive; you choose the max archive size and larger
  data is split. Expiry "doesn't affect your data". Help (fetched).
- **Reviewers.** Praise Takeout's completeness. Complain about long waits with no progress, split archives
  (missing one part = missing files), and stuck "Zipping…" in Drive. Third-party.
- Links: support.google.com/accounts/answer/3024190 · support.google.com/photos/answer/6128858 ·
  support.google.com/drive/answer/2423534

**Take-away:** delete = move away with a short undo; background job = request, leave, notified, listed in-app,
**expires with a plain date**, and expiry never touches the originals. Avoid Drive's tab-bound zipping.

### 2.8 Dropbox: folder download as zip (the refusal moment)

- **Flow.** dropbox.com → folder → Download → zipped server-side → browser download. Over the limit you get **"The
  zip file is too large"** and the folder simply doesn't download. The limit is **10,000 files** plus a size cap
  that forum posts report as 1 GB, 20 GB or 250 GB depending on the year. The suggested way out is "download the
  files individually or use the desktop app". Third-party (Dropbox Forum moderators). The official help page URL
  returned 404 when fetched.
- **Reviewers / forum.** Long-running complaint threads ("never-ending issues"): the message doesn't say how far
  over you are, and the way out means leaving the web app.
- Link: dropboxforum.com/discussions/101001012/how-to-workaround-zip-file-is-too-large-error/541418

**Take-away (avoid):** a refusal that names neither the limit nor the overshoot and offers no in-place way to trim.
Exactly the moment MUT-1343 fixes.

### 2.9 Also seen (one line each)

- **Wave receipts:** years of "stuck forever in Processing" threads. The advice was "delete and re-upload", and
  removing auto-scan in 2021 lost unconfirmed receipts. Shows why a card that never leaves "Reading…" destroys
  trust (MUT-934). Third-party (Wave Community).
- **iCount:** no bulk backup-by-email equivalent found in public help. Not compared further.

---

## 3. Patterns per moment

### Moment 1: Delete junk from To review

| | Dext | QuickBooks | Zoho | Google Photos | MTB3A phone (MUT-1327) |
|---|---|---|---|---|---|
| Single delete place | Actions menu | Row Action ▾ | Row More ▾ | Bottom bar, beside Share | Review page |
| Bulk delete place | Actions menu on selection | "Delete selected" batch action | More ▾ on selection | Selection bar | n/a |
| Safety | Restorable from history | Confirm (community) | None, permanent | Trash 30 d + Undo snackbar | Undo (delayed DELETE) |

- **Undo beats confirm** for a high-frequency, recognised-at-a-glance action (Photos, MTB3A phone). Confirm is for
  rare, costly actions (Dext deleting a whole claim).
- **Count and next item.** No app documents it, but the Photos/Gmail norm is: the item leaves the list at once, the
  count drops at once, and focus moves to the **next** item (on a review page: open the next To-review file, or the
  empty state if it was the last). Undo puts it back **in its old place** and the count back up.
- **Bulk.** One toast for the whole batch with the number ("3 deleted · Undo"), never one toast per item.
- **What can't be deleted.** QuickBooks/Zoho delete only unconfirmed items. MTB3A: Filed receipts are managed from
  their expense (out of scope). In a mixed selection, delete the deletable ones and say how many were skipped, or
  disable Delete with the reason as a short label. Decide in the plan.

### Moment 2: Documents zip and the background hand-off

| | Expensify | Morning | Takeout | Drive |
|---|---|---|---|---|
| Starts from | Selection bar | Period form | Export form | Selection |
| While preparing | In-place status window | Nothing in-app | Listed on Takeout page | Corner panel |
| Leave and return | Window comes back after refresh | Email only | Email + page | Lost if tab closed |
| Delivery | Auto-download / Concierge message | Emailed link (login needed) | Email + page link | Browser download |
| Expiry | Not stated | Not stated | ~7 days, 5 downloads | n/a |

- Best combination: **in-place row status that survives leaving** (Expensify) + **a second channel when ready**
  (Takeout email / phone local notification) + **a plain expiry date and a one-tap "prepare again"** (Takeout) +
  **link needs login** (Morning).
- Small periods should not see any of this: stream straight away as today, and switch to preparing only when the
  server says `background: true`. Nobody wants a "preparing" step for 12 files.
- Phone: the ready file goes to the **share sheet** directly (WhatsApp/Mail), because that's why they downloaded.

### Moment 3: Refused bulk download

- The bad baseline is Dropbox (generic "too large", no numbers, leave the web app). MTB3A's current copy already
  names the limit ("200 مستند على الأكثر في الملف", "أكبر من 500 ميغابايت. حدّد أقل."), but drops the selection.
- Pattern: refusal shown **beside the selection count**, selection intact, the **overshoot as a number** (e.g.
  "260 / 200"), and the fastest trims a tap away (narrow the period filter; select the biggest files). The
  download button re-enables live as the count falls under the limit. Third-party tools for Xero split into parts
  instead. MTB3A keeps one file per hand-off, so trimming or a shorter period is the way out, not auto-splitting.
- Persist the selection across the refusal and a reload (sessionStorage), not across sessions.

### Briefly: file onto an existing expense / live gallery

- **Match before create** (QuickBooks Match, Dext duplicate review): MTB3A already has Link to… with Matches first.
  The gap is plain refusals. QuickBooks' community shows how much generic "couldn't" messages confuse people.
- **Live cards** (Dext's Processing section with time remaining; Wave's stuck Processing as the cautionary tale):
  poll while any card is reading, stop when none is, and give a card that reads for too long a visible end state
  (failed / read by hand) rather than an eternal "Reading…".

---

## 4. Content

### Words the apps use (patterns; not to be copied)

| Job | Seen in apps (EN) | Note |
|---|---|---|
| Delete one | Delete · Trash · Move to trash | "Trash" implies a bin MTB3A doesn't have; use Delete |
| After delete | "Moved to trash · Undo" · "{n} deleted · Undo" | Number + verb + Undo, nothing else |
| Bulk action | Delete selected · Actions ▾ · More ▾ | A visible button beats an overflow for the main verb |
| Preparing | Preparing… · Zipping… · gathering receipts | One word + ellipsis |
| Choice while waiting | "Send me the file when it's ready" (Expensify) | The only explainer-ish line that earns its place |
| Ready | "Your … download is ready" · Download archive · Download file | Email subject = status; button = verb |
| Expiry | "expires in about 7 days" · expired | Takeout states the date; give a date, not a rule |
| Too large | "The zip file is too large" (Dropbox) · "No receipts to download" | Add the numbers; Dropbox shows why |

### Arabic first (existing MTB3A vocabulary, keep it consistent)

The repo already settles most words. Reuse them, don't invent synonyms:

- Undo: **تراجع** (everywhere, portal and phone). Countdown variant exists: `تراجع · {seconds}`.
- Deleted (phone, MUT-1327): **حُذف الإيصال**. Refusal: **لم يُحذف. المصروف مقفل.** Bulk needs ICU plurals
  (Arabic has six forms: 0, 1, 2, 3–10, 11–99, 100+): حُذف إيصال / حُذف إيصالان / حُذفت 3 إيصالات / حُذف 11 إيصالًا.
- Preparing: **جارٍ التحضير…** (portal and phone already use it for the zip and period download).
- Download: the portal uses **تحميل (zip)**. Keep تحميل; don't mix in تنزيل.
- Too large: existing **أكبر من 500 ميغابايت. حدّد أقل.** and **200 مستند على الأكثر في الملف**. For the kept
  selection, a count form reads naturally: **{n} من 200** beside the selection count.
- Suggested new, short: Ready → **جاهز**. Button → **تحميل**. Expiry → **متاح حتى {date}**, and once expired
  **انتهت صلاحيته · حضّره من جديد**. Failed → existing **تعذّر تحضير الملف.** + **حاول مجددًا**.
- Notification (phone, local): title = **ملف {period} جاهز**, no body sentence. Avoid "تم بنجاح"-style filler.
- Use the period name the way people say it to an accountant: **تشرين الثاني 2026** (Levantine month names, as
  the app already does), or a two-month VAT period as **أيلول–تشرين الأول 2026**.

### English

Delete · "{n} deleted" · Undo · Preparing… · Ready · Download · "Available until {date}" · "Expired · Prepare
again" · "{n} of 200" · "Over 500 MB. Select fewer." Notification: "{Period} documents ready".

### Hebrew

מחיקה · "נמחקה קבלה" / "נמחקו {n} קבלות" · **ביטול** (the usual Hebrew Undo on Google/Apple; avoid "בטל פעולה") ·
מכינים… (or בהכנה…) · מוכן · הורדה · "זמין עד {date}" · "פג תוקף · להכין שוב" · "{n} מתוך 200". Israeli users
know "גיבוי והורדת מסמכים" from Morning; MTB3A's own label stays "מסמכים" (documents), not "גיבוי" (backup), since
this is a hand-off, not a backup.

### Zip naming (what the accountant sees)

None of the apps document a good file name. Recommend: business name + period + kind, Latin-safe digits, e.g.
`{business}-2026-11-documents.zip`, with folders inside for receipts and issued documents, so the accountant can
tell two months apart in their Downloads folder.

---

## 5. Steal / avoid

**Steal**

1. **Undo toast instead of "are you sure?" for deleting a To-review file, single and bulk, with the count in the
   toast** (Google Photos; MTB3A phone MUT-1327). The item leaves at once, the count drops, focus moves to the next
   file. Undo restores it in place.
2. **Delete as a visible verb beside the other actions**: on the review page beside Move / Link to, and in the
   gallery's selection bar beside Download (QuickBooks' "Delete selected" beside Confirm/Review; Dext's Actions).
3. **In-place "Preparing…" row that survives leaving and refreshing, then turns into Download** (Expensify's status
   window that returns on reopen). Phone adds a local notification when ready and opens the share sheet.
4. **A ready file with a stated expiry date and a one-tap "prepare again", where expiry never touches the
   originals** (Google Takeout: ~7 days, email when ready, listed in-app).
5. **The download link needs the person's login** (Morning's emailed zip link): right for a zip of tax papers. If
   email is added, it carries the link, never the file.
6. **Refusal that keeps the selection and shows the overshoot as a number next to the count**, with the button
   re-enabling as they trim (the opposite of Dropbox).

**Avoid**

1. **Tab-bound zipping that dies when the tab closes** (Google Drive "Zipping…" forum complaints). The job must
   live on the server and in the row, not in the open tab.
2. **Email as the only sign that something is coming** (Morning): show the state in the app first; email or
   notification is the second channel.
3. **A generic refusal with no numbers and a way out that leaves the app** (Dropbox "zip file is too large").
4. **Hiding delete in an overflow or behind a workaround** (QuickBooks users asking where delete is; Zoho's More ▾,
   permanent and without undo).
5. **A status that never ends** (Wave's receipts stuck in Processing; Drive's stuck Zipping): every Reading… and
   Preparing… needs a timeout into a visible failed state with Try again.
6. **Splitting one hand-off into parts the person must reassemble** (Drive's 2 GB parts, Xero third-party
   200-file parts): one period = one file. Too big → shorter period or fewer files, said plainly.

---

## Sources

- Dext: help.dext.com/en/articles/105789-the-costs-inbox · help.dext.com/en/articles/416742-what-is-the-archive-in-dext ·
  help.dext.com/en/s/article/how-to-delete-an-expense-report · capterra.com/p/160189/Dext/reviews/ ·
  apps.xero.com/sg/function/bills-expenses/app/dext/reviews
- Expensify: help.expensify.com/articles/new-expensify/reports-and-expenses/Search-and-Download-Expenses
- QuickBooks: quickbooks.intuit.com/learn-support/en-us/help-article/bank-transactions/match-transactions-quickbooks-online/L0MF3Fn6y_US_en_US ·
  teachucomp.com/how-to-upload-receipts-and-bills-in-quickbooks-online/ · Intuit Community threads on deleting receipts
- Hubdoc / Xero: central.xero.com/s/topic/0TO3m000001DtP9GAK · allattached.com/guides/hubdoc-download-all-documents-zip ·
  productideas.xero.com/forums/967121-users-setup/suggestions/44960626-files-bulk-export-print-attached-files
- Zoho Expense: zoho.com/us/expense/help/expenses/managing-expenses/ · zoho.com/us/expense/help/reports/managing-reports/
- Morning / Green Invoice: greeninvoice.co.il/help-center/invoices-backup/ · greeninvoice.co.il/magazine/permissions/
- Google: support.google.com/accounts/answer/3024190 · support.google.com/photos/answer/6128858 ·
  support.google.com/drive/answer/2423534
- Dropbox: dropboxforum.com/discussions/101001012/how-to-workaround-zip-file-is-too-large-error/541418
- Wave: community.waveapps.com/discussion/713/receipts-stuck-forever-in-processing-status
- MTB3A existing wording: `src/hosted/i18n/ar.json` (portal), `mutaba3a-flutter/mutaba3a/lib/presentation/l10n/app_ar.arb` (phone)
