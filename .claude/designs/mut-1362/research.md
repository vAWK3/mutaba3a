# MUT-1362 research: same expense saved in two profiles

Verified = read on a live page (link given). Unverified = search snippet, forum, or inference only. Researched 2026-12-11.

## 1. The person's life

Who has several profiles
- Freelancer: personal profile plus one business profile. Phone camera is one tap away from either.
- Small-firm owner: two businesses (for example a shop and a side company), each its own books and VAT.
- Couple or family: one person's own personal and business profiles; a receipt for a shared meal or a phone bill.

How the same receipt ends up in two (all inferred from product shape, not yet from MTB3A data; check PostHog upload events before sizing)
- Batch scan with the wrong profile active, notice, switch profile, scan the stack again.
- The same email forwarded to two profile addresses ("to be safe", or one for the accountant of each).
- Sharing one file into the phone app twice (share sheet remembers the last profile, or the person picks differently the second time).
- A mixed expense (fuel, phone, rent) deliberately put in both personal and business; one copy should usually go.
- Uploading a statement or archive that includes receipts already filed elsewhere.

What they do today: nothing reliable. They remember, scroll the other profile's list, or find out at month end or when the accountant asks. Most leave both.

Cost
- Double VAT or input-tax claim if both profiles are VAT-registered under one person (audit exposure, not just a wrong number).
- Inflated expense totals and understated profit in one profile; personal spend wrongly lowering business profit.
- Trust: a tracker that counts twice loses the person's confidence in every total.

## 2. Similar apps

Headline: no app found does cross-company duplicate detection. Every one that documents its scope limits the check to one organisation or account. MTB3A's own-profiles-only check is therefore unusual, so there is no direct pattern to copy for the cross-profile part; copy the review UX.

| App | Duplicate handling | Status |
|---|---|---|
| Xero | Bill check compares contact, reference, amount; "Duplicate Bill" review messages. Admin on the ideas forum: checks are "limited to within a single organisation only", not compared across orgs even in the same group; not planned. Users complain: false positives on recurring bills, on amended versions of a voided bill, flags reappearing after "Keep all"; no way to turn it off. | Scope quote verified: [Xero ideas, cross-org request](https://productideas.xero.com/forums/967115-invoices-quotes/suggestions/50713784-invoicing-group-entities-cross-organisational-d). Field list and complaints: forum snippets, [opt-out request](https://productideas.xero.com/forums/967139-purchase-orders-bills-inventory/suggestions/49409297-bills-option-to-customise-or-turn-off-duplicate); no official help page found |
| Hubdoc (Xero) | Flags a document with same supplier, date and amount as one already uploaded. Actions: trash the copy, or mark "not a duplicate". Reviewers say too narrow (all three must match exactly). | Xero blog verified via search result: [Hubdoc duplicate document detection](https://blog.xero.com/2020/12/hubdoc-duplicate-document-detection/); complaints unverified forum posts |
| Dext Prepare | Two layers. (a) Identical file twice: blocked at upload, message "This item already exists in your account", no item created. (b) Different file, same purchase: extracted data compared; three modes Automatic (delete, restorable from Submission history as "Confirmed duplicate"), Review (item stays in inbox "To review" with amber dot, compare side by side), Off. Per-supplier override. Compares only within the same Dext account; costs only. Admins and accountants review. | Verified: [Dext help](https://help.dext.com/en/articles/216124-how-does-dext-handle-duplicate-documents) |
| Expensify | "Potential duplicate" flag, Fix badge, expense on hold. Matches amount, currency, date; receipts add merchant, order number, card last 4. Actions: Review duplicates, pick one by radio, "Keep all" or "Keep selected", Confirm. Auto-dismiss with note "Concierge resolved", Explain link. Skips split expenses and card imports. Paid plans only. Per workspace/report. | Verified: [Expensify help](https://help.expensify.com/articles/new-expensify/reports-and-expenses/Duplicate-Detection) |
| Zoho Expense | Automatic on date, amount, currency. Expenses list shows "Looks like a duplicate expense. Resolve now"; actions: mark not a duplicate, or delete. In a report it becomes a Warning violation. | Verified in search extract of [Zoho KB](https://www.zoho.com/us/expense/kb/admin/expenses/detect-duplicates/); scope across orgs not stated (assume single org: unverified) |
| QuickBooks Online | Duplicate bill-number warning is a setting (Advanced > Other preferences), per company. Receipt capture: no documented duplicate warning found; community says retrying after an error makes a second copy, shown in For Review, and deleting one still flags the other. Multi-company: nothing found. | Setting verified in community answers ([QBO community](https://quickbooks.intuit.com/community/banking-4/managing-duplicate-receipts-31893)); rest unverified |
| XBert (add-on for Xero/MYOB) | "Duplicated attachment": same supporting document on more than one supplier bill. This is the only file-identity check found, and still inside one org. | Search snippet: [XBert help](https://support.xbert.io/en/articles/15583411-duplicated-attachment); unverified detail |
| Qoyod (Saudi) | Only a warning on a second credit note for the same sales invoice, can be disabled. Nothing on expense receipts. | [Qoyod release](https://www.qoyod.com/en/releases/duplicate-credit-note-warning/) seen in results, not opened. Daftra, Green Invoice, Morning: nothing found (not searched deeply; unverified either way) |

Not covered: Wave, FreshBooks, Pleo, Ramp (no useful help page surfaced in time).

Reviewer themes: people like seeing both items side by side and a one-tap "not a duplicate"; they hate warnings that cannot be dismissed for good (Xero reappearing flags) and field-only matching that flags recurring bills.

## 3. Content

What the apps say (patterns only): "Potential duplicate", "Looks like a duplicate", "already exists in your account" (identical file), "Confirmed duplicate", "Keep all", "Keep selected", "Not a duplicate". None name the other workspace; MTB3A's chip naming the other profile is new.

Proposed MTB3A wording, minimal, no explainer sentences. Draft until Basel or a native reviewer approves; run through `docs/i18n/arabic-copy.md`.

| Key | English | Arabic (MSA, Levantine-friendly) | Hebrew |
|---|---|---|---|
| Chip on To review row | Also in {profile} | موجود أيضًا في {profile} | קיים גם ב{profile} |
| Books check action 1 | Keep in {profile} | أبقِه في {profile} | להשאיר ב{profile} |
| Books check action 2 | Both are right | الاثنان صحيحان | שניהם נכונים |
| Rule title (R8) | Same file in two profiles | الملف نفسه في ملفّين | אותו קובץ בשני פרופילים |

Notes
- Arabic: "ملف" is the matter label in MTB3A (الملف), so using it for a profile in R8's title collides. Check the portal's profile noun first (profile may be «الحساب» or «البروفايل» in ar.json) and reuse it; do not invent. The row above is a placeholder.
- Arabic "أبقِه" is imperative and reads direct; alternative «إبقاء في {profile}» matches button-noun style used elsewhere; pick whichever ar.json already uses for similar actions.
- "Both are right" is short in all three; avoid «كلاهما صحيح» (stiffer) and a literal Hebrew "שניהם בסדר" (too casual).
- Chip: name only, never amounts or dates of the other copy.

## 4. Steal / avoid

Steal
1. Review inside the existing queue, not a new screen (Dext: suspected duplicate stays in the inbox "To review" with a marker). Fits the To review chip.
2. Identical file is a different, simpler case from "same purchase" (Dext blocks the exact file, extracted-data match is a second tier). Keep MTB3A's rule file-identity only and say so; do not drift into amount/date fuzzy matching in this epic.
3. Dismissal is remembered (Hubdoc "not a duplicate"; Xero users hate flags that return). "Both are right" must persist per pair, also after either copy is edited.
4. Choose by naming the survivor (Expensify "Keep selected" with a radio). "Keep in {profile}" is the same idea, with the profile name as the label so the choice is never ambiguous.
5. Per-case reversibility (Dext restorable "Confirmed duplicate"). "Keep in" deletes the other copy, so consider soft delete or undo toast; check how MTB3A deletes today.

Avoid
1. Field-only matching that flags recurring bills (Xero, Hubdoc complaints). File hash only avoids it.
2. Flags that cannot be silenced (Xero). Needs the remembered dismissal above.
3. Showing the other workspace's data across a boundary: Xero declines cross-org checks partly because of data separation. Our own-profiles-only rule with name-only chip stays inside that line; never include accountant-granted or shared books (already decided).
4. Silent auto-delete (Dext Automatic mode) as default: for money records with VAT consequences, always ask; do not offer an Automatic mode.
5. Gating on plan (Expensify paid-only): not needed; decided scope is the person's own profiles.

Open data question for the planner: how the file identity is stored (content hash per upload) and whether older uploads have one; without it R8 can only cover files saved after the change.
