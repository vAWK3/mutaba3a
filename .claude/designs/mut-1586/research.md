# MUT-1586 Research: document history log and internal notes

Date 2026-12-13. Research only. Draft Arabic and Hebrew wording is mine, not approved (arabic-copy-pass still applies).
Marks: [verified] = I read it on a live help page or an official text in this session. [partial] = seen only as a search excerpt or a community post. [not found] = searched, nothing.

## 1. The person's life

- **Owner / bookkeeper (desk and phone).** Issues documents at the desk, often chases payment from the phone in the gap between jobs. The questions they ask are always the same three: did I send it, to which address, did they open it; who recorded that payment and when; why does this document look different from the one I printed.
- **Today they use:** WhatsApp scroll-back ("I sent it Tuesday"), the sent folder of their own mail, memory, paper notes on a printout, a column in Excel ("called 3/12, promised Thursday"). The accounting tool only shows a status.
- **What it costs:** a second send "just in case" to a client who already got it; an awkward call ("did you get it?") that a log would have answered; a payment recorded twice or reversed with no trace of who did it; time at month end reconstructing events for the accountant.
- **Accountant** reviewing a client's documents: at the desk, one client after another. Needs to see, without asking the owner, who recorded or reversed a payment, whether a credit note followed, whether a document went out at all, and read the owner's context ("client disputes line 2"). Also wants the trail to be tamper-evident: entries are not editable. Staff in an office add notes for colleagues, not for the client.
- **Trust risk.** A log the owner can edit is worthless to the accountant; a note that can leak onto the PDF or into the mail is a disaster. Both fears shape the design.

## 2. Similar apps

### 2.1 iCount (Israel) [verified, one page]
Source: https://icount.net/help/invoicing/document-comments
- Where: open the document's preview page, click the "i" icon on the right side; an internal log opens with room to write comments.
- Entries: each comment is stamped with time of publishing and the name of the user who wrote it.
- Who sees: "only users in your iCount account"; customers never.
- Print: the page does not say (search summary implied not printed; unverified). Edit/delete: not stated.
- Separate feature: preset comments that DO print (Settings > Design & Texts), so iCount keeps "comment on the document" and "internal log" apart.
- No system event log (sent, viewed, paid) found on that page. Empty state: not documented.

### 2.2 Green Invoice / Morning (Israel) [verified, send log only]
Sources: https://www.greeninvoice.co.il/help-center/email-sending-documentation and .../sending-documentation-app/
- Where: document > actions button > "תיעוד שליחה וקבלת מסמך" (send and receipt log). Same on the app.
- Columns per send: date, recipient email, **document type: original / copy / English copy**, number of opens ("חשיפות"), number of downloads. Open counts may lag (mail-server policy).
- Failures: the page does not show a bounce entry; instead, by default an alert email goes to the owner when a send to a client fails (switchable in document email settings).
- Related [verified, other page]: a customer downloading the emailed document is logged as their consent to receive the original electronically.
- Internal notes on a document: [not found]. Only an internal note on orders (order management page, [partial]) that "stays with the business". Print help page says printing means download first.
- Takeaway: a per-send log in a table with original/copy column is exactly the pattern for the spike below.

### 2.3 Invoice4U and Rivhit (Israel) [not found]
- Invoice4U: only a Verifone page saying documents are viewable under Transaction Report > Documents. No history or notes page found.
- Rivhit: the search surfaced only a hosted copy of the bookkeeping instructions (used in section 3). No help page on history or internal notes found.
- Do not claim anything about their behaviour. Fallback comparison in Israel is iCount and Morning.

### 2.4 QuickBooks Online [partial]
Sources: audit log help https://quickbooks.intuit.com/learn-support/en-us/help-article/audit-log/use-audit-log-quickbooks-online/L2WoVnW6I_US_en_US ; community threads on invoice activity (search results).
- Two separate things:
  1. **Invoice activity** panel (sidebar when you click an invoice in the list; Activity dropdown in the mobile app): sent date, viewed (opens of the emailed link, each view counted, even by the owner per some users), paid. Community says there is no full list of every send; older "Transaction history" exists in places. Users complain activity "disappeared" after layout changes.
  2. **Audit history** (More > Audit history) and the company **Audit log** (Settings): who changed what, when, with Show all / Compare views; only full-access users see it; kept two years; cannot be turned off; automatic changes appear under "System Administration" (e.g. editing a payment's link changes the old invoice).
- Notes: the invoice has "Message on invoice" (customer sees, prints) and "Message on statement" / memo (shows on the customer statement, not the invoice) [partial, labels differ by region]. Neither is truly private. Genuinely internal text lives only in the audit log's neighbour fields. Users keep asking for a private note.
- Takeaway: split "customer-facing activity" from "who edited"; the traps are the System entries and the label confusion between message and memo.

### 2.5 Xero [partial; official article not readable]
Sources: article title only https://central.xero.com/0/article/View-history-and-notes-for-individual-transactions-and-inventory-items (page returned empty to my fetch); community ideas https://productideas.xero.com/forums/939198-for-small-businesses/suggestions/48747737-history-notes-enhance-visibility-of-notes
- History & Notes panel at the bottom of the invoice: system entries (created, approved by, emailed, marked sent, payment applied) plus manual notes added by users, interleaved chronologically with user and time. Xero adds some notes automatically.
- Complaints from users (all [partial]): the notes tab gave no count so people missed notes; entries like "updated" with no detail; "unmarked as sent" appearing unexpectedly; notes on an invoice do not show on the contact; the email-sent action appears on the invoice history but not in the cross-Xero History & Notes report; the layout change in July 2023 moved notes out of view.
- Takeaway: one timeline mixing events and notes is good; a hidden tab with no count and vague "updated" entries are the traps.

### 2.6 Zoho Invoice / Books [partial]
Sources: https://www.zoho.com/inventory/kb/general-overview/zom-comments.html (read; Inventory sibling, covers only location), https://www.zoho.com/us/invoice/help/invoice/managing-invoices.html (search excerpt), API https://www.zoho.com/invoice/api/v3/invoices/
- Section "Comments & History" on the invoice page. History logs each action and who did it. User comments sit in the same stream.
- A "Display in portal" checkbox on a comment makes it visible to the customer if the portal is on; unchecked = internal (default not stated). Comments from the customer portal cannot be deleted by the business.
- API: add, list ("comments & history"), update and delete comment, so comments are editable and deletable; history is not.
- A community post mentions an entry "customer viewed the invoice in the email".
- Complaint: a redesign hid the section.
- Takeaway: one flag per comment for visibility is flexible but risky; ours should be internal only, by construction.

### 2.7 FreshBooks [partial]
Sources: https://support.freshbooks.com/hc/en-us/articles/25756416565901 (Audit Log report), https://www.freshbooks.com/developers/docs/invoices (statuses draft / sent / viewed / paid)
- Status chips on the invoice (draft, sent, viewed, paid) and a company-wide Audit Log report; sent emails can be reviewed in an email log. No per-invoice internal notes found. A MYOB user mentions FreshBooks keeps a record of creation, edits, sending and payment. A per-invoice page was not read.
- Takeaway: a status chip is not a history. People want the list.

### 2.8 Daftra (Arabic region) [partial]
Source: https://docs.daftra.com/en/?p=3762 (title and nav read, body not; steps seen in search excerpt)
- Sales > Invoice management > open the invoice > **"Activity Log" tab**. Records saving, editing, printing and other actions, listed by date from creation. User, filters and notes not confirmed. No internal-notes feature found for invoices.
- Arabic UI wording for the tab not found. Qoyod and Wafeq not checked.

## 3. Israeli rule on copies (for the accountant to confirm; not legal advice)

What I verified from texts:
1. **Instruction 18(b)(2)** of the Income Tax (bookkeeping) instructions, 1973, in a hosted copy of the instructions (https://www.rivhit.co.il/uploaded_files/documents/books_U5424.pdf; unofficial host, undated, shows amendments up to 2004): internal documentation in a computerized accounting system is to be made "באופן המאפשר הפקה זמינה של העתק קריא, הזהה במהותו למקור בציון המלה 'העתק'". So a copy must be readable, same in substance as the original, **marked "העתק"**.
2. **Computerized-system software requirement** (same text, annex on software, and the tax authority computerized-audit guide, quoted in the Caspit copy https://www.caspit.biz/articles/ניהול ספרים ממוחשב - מס הכנסה.pdf, "הוראה 36, נספח ה'(א)(4)"): print internal documentation **from the permanent file only**, "בציון המלה 'מקור' על גבי עותק אחד בלבד והמלה 'העתק' על גבי העותקים האחרים". The guide explains the aim: to prevent producing a printed "original" more than once; a draft from a temporary file is not a produced document.
3. **Circular 24/2004** (https://www.gov.il/BlobFolder/policy/income-tax-professional-inst-24-2004/he/Policy_IncomeTaxInst_hoz24-2004.pdf, official, on computerized documents / 18B): when a computerized document is delivered online, the client receives it marked "מקור" **once only** and cannot download it as original whenever they like; the document must carry the words "מסמך ממוחשב" and a secure or approved electronic signature; sending needs the recipient's consent and a prior registered-mail notice to the assessing officer (in the 2004 text).
4. A temporary or unissued output is marked "טיוטה" (cash-register annex wording; the same idea appears for computerized output).

What the texts do NOT say (as far as I read):
- **No copy counter, no copy number and no reprint date or time is required**. I found no sentence requiring "העתק מספר 3" or a date of reprint.
- **"העתק נאמן למקור" is not in any of the texts I read**; the required word is just "העתק". The longer phrase is a common usage for certifying a photocopy, not shown as a bookkeeping requirement.
- Whether the "original" must be the first PDF *produced* or the first *delivered* is not spelled out; circular 24/2004 ties "מקור" to what the client receives once. Our current behaviour (first produced PDF = מקור, later ones = העתק) follows the "one original" aim but a produced-but-never-delivered original (e.g. a failed send or a download by the owner) is a grey area.
- I could not open the current official text on gov.il or any rule after 2004 (for example the later e-invoice allocation-number regime, or whether the 2004 registered-mail notice still applies). Not verified.

Implications to put to the accountant (questions, not conclusions):
- Is marking each later PDF "העתק" plus a log entry of who produced it and when sufficient, with no counter?
- When the owner downloads the first PDF but the send then fails, is the next download still "מקור"? (Morning logs original / copy / English copy per send, so it treats this as a per-send fact.)
- Does the log itself count as part of the books (retention, no deletion)? The circular says the permanent file must never be deleted; an append-only log fits.

## 4. Content: the words

English entries seen: "Sent", "Viewed", "Paid", "Created", "Approved by", "Emailed", "Marked as sent", "Updated", "Not sent". Fields: "Note", "Notes", "Memo", "Message on invoice", "Comments", "Private note" (common name; not found on any live page above). Zoho: "Comments & History". Daftra: "Activity Log". QuickBooks: "Activity", "Audit history".

Hebrew seen: "תיעוד שליחה וקבלת מסמך" (Morning), "חשיפות" (opens; stiff), "הורדות", "מקור", "העתק", "העתק באנגלית", "הערה פנימית" (Morning orders page), "מסמך ממוחשב". iCount help in English calls it "internal log / comments".

Arabic: none found on live pages. My drafts, Levantine-leaning MSA, common words only, to be reviewed:
| Meaning | Arabic draft | Hebrew draft |
|---|---|---|
| History section title | السجل | היסטוריה |
| Notes section title | ملاحظات داخلية | הערות פנימיות |
| Note placeholder | ملاحظة لك ولفريقك فقط | (omit; per UI-copy rule the title already says it) |
| Issued | أُصدر بواسطة دانة | הופק על ידי דנה |
| Sent | أُرسل إلى x@y بواسطة دانة | נשלח אל x@y על ידי דנה |
| Send failed | تعذّر الإرسال إلى x@y | השליחה אל x@y נכשלה |
| Shared | تمت المشاركة | שותף |
| Downloaded original / copy | نُزّل الأصل / نُزّلت نسخة | הורד מקור / הורד העתק |
| Printed copy | طُبعت نسخة | הודפס העתק |
| Payment recorded | سُجّلت دفعة ٥٠٠ ₪ | נרשם תשלום ₪500 |
| Payment reversed | أُلغيت دفعة ٥٠٠ ₪ | בוטל תשלום ₪500 |
| Credited | صدر إشعار دائن | הופק זיכוי |
| Cancelled | أُلغي المستند | המסמך בוטל |
| Written off | شُطب المتبقي | נמחק החוב |
- Prefer "نسخة" for copy in Arabic UI? The printed mark on the PDF stays «نسخة» next to "העתק"/"מקור" as the product already does; confirm with Basel's existing PDF.
- Avoid "Viewed" claims we cannot back: opens by mail pixel are unreliable (Morning itself warns of delay; QBO users report double counting). If we show opens, call it "فُتح الرابط / נפתח הקישור" (link opened), not "read".
- Use people's names, not "someone": "بواسطة دانة". For the owner's own actions on the phone, the same.

## 5. Steal / avoid

Steal
1. **Per-send table with original/copy column** (Morning): date, recipient, kind, and counts only if reliable. Directly serves the spike: each send and each download records which mark was on it.
2. **One timeline mixing system events and notes, newest first, each with a name and time** (Xero, Zoho): the accountant reads one stream. Notes visually distinct (bare row, no chip), per UI rule "group, keep rows bare".
3. **Internal by construction** (iCount: only account users; Zoho Books retainer comments cannot be seen by customers). No "show to customer" checkbox; a note never enters PDF, mail, share page or API shapes the client reads.
4. **Append-only log** (QuickBooks audit log: cannot be turned off, two-year retention; Zoho history is not editable via API while comments are). Entries are never edited or deleted, even by the owner. Notes: allow edit/delete only with the edit itself logged, or make notes append-only too; decide with Basel (open question).
5. **Failure shown in the log and alerted** (Morning emails the owner on send failure): a "send failed" entry with the address and a reason in plain words, plus a resend action next to it.

Avoid
1. **Hidden section with no count** (Xero's notes tab, Zoho's redesign): show the number of notes on the page header or tab.
2. **Vague entries** ("updated", Xero): say what changed ("payment ₪500 recorded"), and never log system noise as user edits (QuickBooks "System Administration" entries confuse people).
3. **Two near-identical fields with customer-facing and private text** (QuickBooks "message on invoice" vs "memo on statement"): one note field, labelled "internal", nothing else with a similar name.
4. **Open counts presented as fact** (Morning lag, QuickBooks counting owner's own views): label as link opened, exclude the owner's own views if we can tell.
5. **Status chip instead of history** (FreshBooks draft/sent/viewed/paid): keep the status for the page, history for the trail; and do not duplicate the same event in both places (Xero's emailed-but-not-in-report gap).

## Open questions for Basel and the accountant
- Copy marking: confirm section 3 questions with the accountant; check the official gov.il text.
- Notes: editable and deletable, or append-only? Visible to the client's accountant? Per profile staff roles (who may write)?
- Opens tracking: ship it or leave it out for v1?
- Log placement on phone: a screen reached from the document, with the note count on the entry row.
