# MUT-1067 research: Receipts by email

Written 2026-12-02 by the epic-ops planner (Plan · MUT-1067), before any shaping or wireframes, as Basel asked.
It folds in the housekeeper's competitor-terms page (Confluence MTB3A 34603009).

Evidence tags:
- **[live]** means the fact was read on the live page on 2026-12-02.
- **[snip]** means it comes from a search snippet or a third-party blog only.
- **[mem]** means it is background knowledge that was not verified this session.

Patterns only. Nothing here is copied text or art.

---

## 1. The person's moment

- **Who.** An established small-business owner (shop, agency, clinic, consultant) or a household keeping personal books. They write Arabic first, sometimes Hebrew or English. An accountant often sits on the other side (MUT-558).
- **Where the receipt is.** It is already in their email:
  - online orders (AliExpress, Amazon, SHEIN, ASOS, eBay, Next, Temu, iHerb);
  - SaaS and utility invoices (Google, AWS, Netlify, the phone company, the electricity company);
  - supplier PDFs.
- **The moment.** They meet it in two places:
  - on the phone, in Gmail, Outlook or iOS Mail, right after a purchase or while scrolling the inbox;
  - on the desktop, during a month-end or VAT-period catch-up.
- **What they do today.**
  - Screenshot the email, or save the PDF, then share it to MTB3A (MUT-257).
  - Forward the email to the accountant on WhatsApp or by email.
  - Leave it in the inbox and lose it.

  The operator's 2026-12-02 filing for نال shows the cost: 22 AWS PDFs had to be uploaded by hand, and 19 of them had already been typed as expenses (MUT-1055).
- **Our usage today.** We have no data on how people capture receipts:
  - Prod receipt reading saw 35 uploads in 30 days (receipt-reading baseline, 2026-12-02). PostHog sends no receipt events at all.
  - Over the last 60 days PostHog shows `expense_recorded` 107 times by 10 people, and `income_recorded` 16 times. The product is in pilot.
  - There is no data on how many of those receipts started in email, so the epic's success events are also the first baseline.
- **The cost of the current path.** A body-only order email has no file to share. A screenshot of a long HTML order is cut off and reads badly. Each receipt takes about 4 to 6 taps across two apps, so most never arrive.

## 2. Similar apps

### Global

| App | Address model | Sender check | Lands in | Body-only email | Limits | Notes |
|---|---|---|---|---|---|---|
| **Ramp** | One shared address, `receipts@ramp.com` [live] | Login email, or an added address confirmed by a 6-character code [live] | Matched to a card transaction | Unknown | Unknown | Closest to our model. Separate addresses per intent (receipts, reimbursements, bills) [snip]. Tells people to forward the original email, because chains strip data [snip]. Says nothing about Gmail's forwarding confirmation. |
| **Expensify** | One shared address, `receipts@expensify.com` | Primary login or a verified secondary address (code, web only) [snip] | SmartScan expense, created at once | Body rendered to an image; long bodies get cut off (GitHub issue #104138) [snip] | Unknown | Complaint: forwards that silently never arrive ("50+ Home Depot receipts never showed up") [snip]. Duplicates flagged [snip]. |
| **SAP Concur** | One shared address, `receipts@concur.com` [snip] | Verified profile emails, up to 3 (or 5) [snip] | "Available Receipts" holding area, never created as an expense on its own [snip] | Unknown | 3 or 5 addresses | Auto-forwarded mail often rejected (SPF/DKIM break) [snip]. |
| **QuickBooks Online** | One address per user, `name@assist.intuit.com` [live] | One registered sender per user, plus an admin toggle that is "the step that gets missed most often" [live] | Receipts inbox, unmatched [snip] | Skipped [snip] | 20 MB per file, one receipt per file [live] | Only product that bounces, with a reason ("not registered") [live]. Gmail plus-addresses fail [live]. |
| **Dext Prepare** | Address per user (`name@dext.cc`), a "multiple" address that splits per page, and one per account [live] | None: the address is the secret | Costs or Sales inbox, plus a submission history listing duplicates and rejects with reasons [live] | Not documented | Usually within 30 minutes | Gmail's verification goes to the Dext login email; needs an owner dropdown [live]. Too many address variants. |
| **Hubdoc** | One address per organisation [snip] | None | Inbox, one document per attachment | Body ignored unless a setting renders it to PDF [snip] | 1,000 per day [snip] | `#split` and `#note` subject tags. |
| **Zoho Expense** | One address per user, can be changed [live] | None: "any email address" [live] | Autoscanned expense | Unknown | 15 MB per attachment; each attachment becomes its own expense [live] | Gmail's code lands in Zoho [snip]. |
| **Xero** | One address per organisation (bills, files) [snip] | None | Draft bill to review [snip] | HTML bills not accepted [snip] | 25 MB | |

### Regional

| App | Address model | Sender check | Lands in | Plan | Notes |
|---|---|---|---|---|---|
| **Morning (Green Invoice)**, he | One address per account. Path: הוצאות › + › "מהמייל" › "העתקת כתובת". Tip: save it as a contact [live] | Not documented | Draft list "הוצאות לאישור", then "הוצאות מאושרות" [live] | Best plan and up, and trial [live] | One file per email, attachments only; links don't count [live]. No body reading, so order emails fail. Category defaults to "כללי". Date, number and amount often typed by hand. WhatsApp variant too [snip]. |
| **SUMIT**, he | One expenses address per business [snip] | The only allowlist found: "authorised addresses for sending expenses", one sender across several businesses [snip] | Expenses module | "Free and unlimited" [live] | Gmail auto-forward guide makes people dig Gmail's verification link out of SUMIT's outgoing mail, and says auto-forward is not supported [live]. |
| **Wafeq (وافق)**, ar | Smart email address per business ("بريد وافِق الذكي"), under صندوق الوارد; WhatsApp is a sibling channel [live, updates page] | Not stated | Every document becomes a draft (مسودة) to approve [live] | Not stated | Closest Arabic analogue to To review. |
| **iCount, Rivhit, Invoice4U, EZcount, Daftra, Qoyod** | No email intake found [snip] | | | | Daftra leads with QR e-invoice scanning. Qoyod only sends documents out. |
| **Finbox**, he | A third party that forwards collected invoices into SUMIT, Morning and iCount [snip] | | | | People pay for inbox-to-books automation. |

**What this means for us**

- In the region, only Morning, SUMIT and Wafeq have email intake. None of them reads body-only order emails.
- So per-shop rules for AliExpress, Amazon, SHEIN, ASOS, eBay and Next are a real gap in this market, not a me-too feature.
- Review before saving is the norm in the region (Morning, Wafeq). Our To review matches it.

## 3. Content and terms

### Words our app already uses (housekeeper, from the app's arb files)

- **To review** = للمراجعة / לבדיקה. Use these. Don't add a second name for the same state: no Inbox, Drafts, Pending or Unsorted. Unsorted already means the capture target.
- Morning's «לאישור» is their word, not ours.

### The verb people see on the Forward button

| Mail client | Arabic | Hebrew | Source |
|---|---|---|---|
| Gmail | «إعادة توجيه»; settings «إضافة عنوان إعادة التوجيه» | «הוספת כתובת להעברה» | [live] |
| Outlook | «إعادة توجيه» | «העבר» | [live] |
| iOS Mail | Not verified | «העברה» (noun) | [live, partial] |

This matches Basel's feature line:
- en "Just forward."
- ar «أعِد توجيهها، والباقي علينا.»
- he «פשוט מעבירים.»

### Proposed terms (native check needed where marked)

| Concept | ar | he | en |
|---|---|---|---|
| The address | عنوان الإيصالات [kn] | הכתובת לקבלות [kn] | Receipts address |
| The sender list | العناوين الموثَّقة [kn] | כתובות מאומתות [kn] | Your addresses (verified) |
| The original email | الرسالة الأصلية | המייל המקורי | Original email |
| Source label on a receipt | من البريد | מהמייל | From email |
| Monthly cap | الحد الشهري | מכסה חודשית | Monthly limit |

- «מהמייל» is also Morning's menu word.
- Hebrew apps write «מייל» in UI; Apple writes «דוא״ל». Use «מייל», the everyday word.

### Copy patterns competitors use (patterns only)

- **Two-step explanations**: "send it to the address", then "review and approve" (Morning, Wafeq).
- **A copy button** next to the address, and a tip to save the address as a contact (Morning).
- **Help pages** spend most of their words on Gmail and Outlook auto-forward rules (Dext, SUMIT, Ramp).
- **Nobody says** what happens to mail from an unknown sender, and nobody promises that nothing is saved without you. Both are ours to say in one line: everything waits in To review.

### Tax wording for Israel (low confidence; needs an accountant)

- Input VAT needs a proper חשבונית מס (VAT law §38). An order confirmation or a foreign receipt (AliExpress, Amazon) is not one [snip].
- A scanned document must carry "מסמך סרוק" under the bookkeeping rules [snip].
- **Product rule:** never claim "valid for VAT" or "tax invoice" in copy. We file the email and keep the original; the accountant decides.
- This belongs in the help page (MUT-1079), stated as a fact, without advice.

## 4. Order emails with no attachment

| Shop | What arrives | Watch out for |
|---|---|---|
| AliExpress | HTML confirmation with order number, date, items, amount and payment method. The PDF invoice is a download on the order page. IL buyers are usually charged in USD [snip] | One order splits into parcels per seller. |
| Amazon | HTML from `auto-confirm@`, `shipment-tracking@` and `order-update@amazon.com`. The invoice is in Your Orders, often not a tax invoice. IL orders are in USD with import fees shown separately [mem/snip] | Several emails per order: Ordered, Shipped, Delivered, Refund issued, Cancelled. |
| SHEIN | HTML in the account language (Arabic and Hebrew exist). ILS or USD [mem] | Splits shipments by warehouse. |
| ASOS | HTML confirmation, then dispatch emails, which can be several [mem] | Returns and refunds come as separate emails. |
| eBay | HTML order and payment receipt. Seller invoices are separate [mem] | Several sellers in one cart. "Shipped" and "Return received" look like receipts. |
| Next (IL franchise) | Sender not verified. May issue an ILS tax invoice [mem] | Needs real samples. |

**What follows**

- Classify every email first: confirmation or payment, shipping, delivery, refund, cancellation. Only a confirmation or payment email becomes a receipt in To review. The others are skipped, or marked when it's unclear.
- Dedupe by (shop, order number) as well as Message-ID plus attachment hash.
- **schema.org Order JSON-LD:**
  - Gmail reads it only from registered senders.
  - No source confirms these six shops embed it, though Amazon and eBay did historically [mem].
  - Try it first because it's cheap. Never depend on it.
- **Fixtures are the real work.**
  - Collect anonymised real forwards per shop, in ar, he and en.
  - Confirm each shop's sender domains and DMARC policy with `dig` while collecting them.
- **Later shops:** Temu, iHerb, Terminal X, KSP, Noon/Amazon.ae, Namshi.

## 5. Receiving mail, authentication and forwarding

### Providers

| Provider | What the webhook carries | Auth results | Size | Region and cost |
|---|---|---|---|---|
| Resend Receiving | Metadata only. Body, headers and attachments need extra API calls. Mail is kept even if the webhook is down [live] | Not documented: test whether headers include Authentication-Results | Not documented | Received mail counts toward the shared send quota (free tier 3,000/month) [snip]. We already use Resend for sending (MUT-359). |
| Amazon SES receiving | | SPF, DKIM and DMARC verdicts, including the policy on a fail [snip] | 40 MB to S3 | `eu-west-1` inbound; about $0.10 per 1,000 [mem]. We have no AWS footprint. |
| Cloudflare Email Routing + Workers | Raw MIME | Prepends Authentication-Results (`mx.cloudflare.net`); read the first one only [live] | 25 MiB in the example | Free tier. |
| SendGrid Inbound Parse | Raw MIME option | SPF and DKIM fields, no DMARC [live] | 30 MB | No EU region. |
| Postmark Inbound | | Spam headers only [live] | | US-hosted. |
| Mailgun Routes | Raw MIME | Not confirmed | 25 MB | |

The spike (MUT-1068) has to prove whatever we pick exposes a DMARC result, or the raw MIME so we can compute one ourselves.

### Who sent it, in the two forwarding modes

- **Manual forward** (the main path, and what our feature line describes):
  - The From is the person's own address, signed by their provider, so DMARC aligns for gmail.com, outlook.com and icloud.com [mem].
  - DMARC pass on From plus a verified sender match identifies the person. Basel's rule works as written.
- **Automatic forward** (a Gmail filter or an Outlook rule):
  - The From stays the shop's, and the shop's DKIM usually survives. The envelope sender is rewritten to the forwarder; Gmail uses `user+caf_=…@gmail.com` and adds `X-Forwarded-For` and ARC [snip/mem].
  - A shared address can't match the person by From in this mode.
  - The research agent recommended per-user addresses. Basel already decided against them, and the decision stands.
  - The way to attribute this mail with a shared address: an SPF pass on the envelope domain, an envelope local-part or `X-Forwarded-For` that matches a verified sender, and a valid ARC seal from that provider. A forged shop mail can't pass SPF for the forwarder's domain.
  - This is a technical rule. The planner records it and the spike proves it on Gmail and Outlook. It never relaxes "a From that fails DMARC files nothing" for manual forwards.
- **Gmail's forwarding confirmation.** Setting up a Gmail filter sends a confirmation from `forwarding-noreply@google.com` to receipts@mtb3a.com. Every competitor handles this badly:
  - SUMIT tells people to dig the link out of an outgoing-mail log.
  - QuickBooks and Concur users can't find it at all.
  - Dext needs an owner dropdown.

  **Steal:** detect that mail, read who asked, and show the confirmation link only to that person, and only if that address is already a verified sender. Never turn it into a receipt.
- **Unknown senders and backscatter.** Never reply or bounce to an unverified sender, a null Return-Path, or `Auto-Submitted` mail. Replying spams forged addresses and gets our domain blocklisted. Basel already decided: drop silently.

  The gap that leaves (Expensify's silent non-arrival) we close inside the app instead:
  - a "last received" line;
  - for an address the person has *started* adding, a quiet note when mail arrives from it before it is verified.

## 6. Steal and avoid

### Steal

1. **One shared address plus your own verified addresses** (Ramp, Expensify, Concur, SUMIT). Ramp verifies with a code; we use a link, as Basel decided.
2. **Copy button, and save as a contact** (Morning). The address sits where people already add receipts, not deep in settings.
3. **Everything is a draft to approve** (Morning «לאישור», Wafeq مسودة, Concur Available Receipts). Ours is the existing To review.
4. **The attachment wins; with no attachment, render the whole body to PDF and keep the original** (Hubdoc). Render full length, never a cut-off screenshot (Expensify's bug).
5. **One attachment = one receipt** (Zoho, QuickBooks). Split automatically; no second address for splitting (Dext's trap).
6. **Surface Gmail's forwarding confirmation in the app** (the gap that SUMIT, Dext and QuickBooks leave).
7. **A visible history of what arrived, with outcomes** (Dext's submission history): filed, duplicate, over limit, not read.

### Avoid

1. **Silent non-arrival with nothing in the app** (Expensify). Show "last received" and the outcome of each mail from a verified sender.
2. **Address-as-secret with no sender check** (Dext, Hubdoc, Zoho, Xero). A leaked address becomes a spam and fraud channel. Basel's rule prevents this.
3. **A hidden second gate** (QuickBooks' admin toggle) and plus-addresses that fail without a word.
4. **Attachments only, one file per email, no body reading** (Morning). Order emails fail.
5. **Hiding the feature behind the top plan** (Morning: Best and up). Ours: every paid plan, capped.
6. **Auto-forward support pushed onto people** (SUMIT). Ours: detect, guide in one line, show the confirmation.
7. **Claiming tax validity.** Nobody can promise it for order emails.

## 7. Open questions for the plan (technical; the planner decides them)

- **Provider.**
  - Prefer Resend Receiving if its headers carry Authentication-Results, or raw MIME so we compute DMARC ourselves.
  - Otherwise SES `eu-west-1` or Cloudflare.
  - The spike (MUT-1068) decides, with an ADR.
- **Auto-forward attribution:** the envelope plus ARC rule above. Prove it on Gmail and Outlook in the spike.
- **Order-email classifier and dedupe key:** (shop, order number).
- **Fixtures:** collect real forwards from the six shops, plus Gmail confirmation mails in ar, he and en.

## Sources

- Ramp: https://support.ramp.com/hc/en-us/articles/360047979213
- Dext: https://help.dext.com/en/articles/416678-set-up-email-forwarding-rules-to-dext
- Zoho: https://www.zoho.com/us/expense/help/receipts/
- QuickBooks: https://quickbooks.intuit.com/learn-support/en-au/manage-your-account/my-receipt-forwarding-is-not-working-from-the-registered-email/00/1093620
- Concur: community.concur.com (verify email addresses; auto-forward rejections)
- Expensify: community.expensify.com/discussion/7915 and github.com/Expensify/App/issues/104138
- Morning: https://www.greeninvoice.co.il/help-center/expense-mail/
- SUMIT: https://help.sumit.co.il/he/articles/8009430 and https://www.sumit.co.il/l/expenses
- Wafeq: https://help.wafeq.com/hc/ar-sa/articles/21711057088412 (403) and the Wafeq updates page
- Gmail ar/he: https://support.google.com/mail/answer/10957?hl=ar and ?hl=iw
- Outlook ar/he: support.microsoft.com, reply-to-or-forward-an-email-message
- Resend: https://resend.com/docs/dashboard/receiving/introduction and /get-email-content
- Cloudflare: https://developers.cloudflare.com/email-routing/email-workers/
- SendGrid: https://www.twilio.com/docs/sendgrid/for-developers/parsing-email/setting-up-the-inbound-parse-webhook
- SES: https://aws.amazon.com/blogs/ses/amazon-ses-now-supports-dmarc-validation-and-reporting-for-incoming-email
- Housekeeper terms: Confluence MTB3A 34603009
