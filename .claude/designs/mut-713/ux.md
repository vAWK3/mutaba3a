# MUT-713 UX: invoicing on Malafat firms (portal and phone)

ux-architect, epic-ops, 2026-12-11. Inputs: `shape.md`, `research.md`, `malafat-contract.md`, brief `../mut-713-firm-invoicing.md` (ADR-513, server points 7 and 8), `DESIGN.md`, MUT-570 / MUT-646 / MUT-661 / MUT-722 / MUT-710 designs, `IssueDocumentDrawer.tsx`, `profileSections.ts`, phone `issue_offer_gate.dart`, `setup_hint_gate.dart`, `profile_details_screen.dart`.
Wireframes: `wireframes.html` (alternative A as picked, portal and phone side by side, en/ar, light/dark, 14 screens; no alternative switch).

**Picked:** Basel, 2026-12-11: alternative A ("In place"), with the Owed row naming the reason (the A+ borrowing from B). His change: "branding is already setup in malafat, it shouldn't be setup again here ... mtb3a should be able to read from it where possible, and if something is missing ask user to go back to malafat to fix it (if you can get the link to it, would be great, with redirect or something?)". Alternatives B and C are dropped; their summary stays in §9 as history.

Settled rules (not reopened): Partners (OWNER) and Bookkeepers (BOOKKEEPER) issue; Submitters see no documents and no issue action. An invoiced record changes only by a credit note. Nothing of the setup is edited in MTB3A on a Malafat firm: brand items come from Malafat's brand pack (`/admin/settings/firm-branding`), invoicing items from Malafat's invoicing section (MAL-1607). Firm details apply from the next document. Free-standing documents need a client and a matter (الملف). Portal and phone use MTB3A's two-step (MUT-710).

## 1. Information architecture

| Object | en | ar | Where it lives |
|---|---|---|---|
| Issued document | Document | المستند | Income › Documents (Issued tab); a client's Documents tab; the document panel (`?doc=`) |
| Document types | Tax invoice · Tax invoice-receipt · Receipt · Credit note | فاتورة ضريبية · فاتورة ضريبية وإيصال · إيصال · إشعار دائن | the issue drawer's type control |
| Matter | Matter | الملف | Client page › Matters; the issue drawer's matter field (required on a free-standing document of a Malafat firm) |
| Invoicing setup | Invoicing | الفوترة | profile settings page `/p/$id/profiles/$editId/invoicing`; phone Profile › Invoicing. Read-only on a Malafat firm |
| Firm branding (Malafat) | Firm branding | هوية المكتب | read-only group in Invoicing; fixed in Malafat `firm-branding?tab=identity|documents` |
| Invoicing (Malafat) | Invoicing | الفوترة | read-only group in Invoicing; fixed in Malafat's invoicing section (MAL-1607) |
| Missing item | Missing | ناقص | an item the next document needs that Malafat hasn't set; carries Fix in Malafat |

### What the Invoicing section shows on a Malafat firm (grouped as Malafat groups them)

| Group (source) | Item | Required to issue | Malafat place (`fixUrl`) |
|---|---|---|---|
| Firm branding (`brand`) | Firm name, per document language (ar · he · en) | yes, in the document's language | `firm-branding?tab=identity&focus=name-<lang>` |
| | Address, per document language | yes, in the document's language | `…tab=identity&focus=address-<lang>` |
| | Phone · Email · Website | no | `…tab=identity&focus=<field>` |
| | Logo | no | `…tab=identity&focus=logo` |
| | Signature and signatory · Stamp | no | `…tab=documents&focus=<field>` |
| | Document footer (Malafat's disclaimer) | no | `…tab=documents&focus=disclaimer` |
| Invoicing (`invoicing`) | VAT file or company number · Dealer type | yes | MAL-1607 section, `focus=<field>` |
| | Registered name · Bank details | no | same |
| | Document language, prices include VAT, payment terms | no (defaults exist) | same |
| | Numbering (next numbers) | yes | same |
| | Tax Authority connection | no (needed for allocation numbers) | same |

Plus the letterhead preview, drawn from these values: what the next document will print.

Entry points to issuing (Partner and Bookkeeper): the save toast / SnackBar offer (MUT-648/661); the Owed row's Issue and Record a payment and issue; Income › Documents › Issue a document (free-standing); the document panel's Issue a credit note; Malafat itself (MAL tickets).

Submitter: no Documents tab, no Issue, no offer, no Invoicing row. Nothing says why.

## 2. Journey

- **Partner, first day after connecting (desk).** Opens the firm's settings › Invoicing. Firm branding came from Malafat with the logo and the Arabic address; the Hebrew address and the numbering are Missing. Presses Fix in Malafat beside "Address · עברית": Malafat opens in a new tab on Firm branding › Identity with the Hebrew address field focused (through sign-in if needed). Saves. Presses Back to MTB3A (or just returns to the tab): the row reads the address, tinted once. Same for Numbering. Status turns Ready to issue.
- **Bookkeeper, month end (desk).** Income › Owed; the first row's Issue reads "Missing in Malafat" because numbering isn't set. She can't fix it (Partners own it in Malafat), so the drawer names the item and says "A partner completes this in Malafat." She messages the partner; later the rows read Issue.
- **Partner, corridor of the Haifa court (phone).** Client pays ₪2,360 by cheque. Records the payment; the SnackBar offers the tax invoice-receipt; one tap issues it.
- **Correcting.** Tax invoice 1042 has a wrong amount. The Owed row says it is invoiced; the only action is Issue a credit note, prefilled from 1042.
- **Firm moved office.** The partner changes the address in Malafat's branding. The Invoicing section shows "Updated in Malafat 11 Dec, 14:05 · from the next document". 1042 keeps the old address.

## 3. Flows

### F1 Read the invoicing setup
Partner/Bookkeeper: profile chip › the firm's settings › Invoicing (portal) or Profile › Invoicing (phone).
1. One line at the top: Malafat mark, "Managed in Malafat", status chip (Ready to issue / N missing).
2. Missing items first (only when any): each row names the item (with its language when per-language) and its group, the chip "Missing", and Fix in Malafat.
3. Then the two groups, Firm branding and Invoicing, each item with its value; optional items with no value read "Not set" and carry Fix in Malafat too (it is the only way to add them).
4. The letterhead preview beside (portal) or above (phone) the groups.
5. "Updated in Malafat {date}, {time} · from the next document" under the top line after a push.
No edit controls anywhere.

Edges: load failed → existing "The invoicing setup could not be loaded…" + Try again. Bookkeeper: same screen, no Fix in Malafat links (Malafat lets only Partners edit invoicing, and Partners and Office admins edit branding); missing rows read "A partner completes this in Malafat." Submitter: no row. Malafat unreachable after the hand-off: nothing changes in MTB3A; the row stays Missing.

### F1b Fix in Malafat (the hand-off)
1. Portal: Fix in Malafat opens `fixUrl` in a new tab (`target=_blank`, `rel=noopener`); MTB3A stays where it was. Phone: opens it in the in-app browser sheet (SFSafariViewController / Custom Tabs), which slides up from the bottom and closes back down.
2. Malafat takes the person through sign-in if needed and lands on the exact tab with the field focused.
3. The person saves in Malafat; Malafat pushes the brand pack (or writes the invoicing item through MTB3A's API).
4. Back to MTB3A: portal re-reads the setup when the tab regains focus; phone re-reads when the browser sheet closes. The changed row tints once (`row-flash`), no toast. If a drawer was open, it is still open with everything typed, and its Issue is available.
5. Proposed for MAL-1671: `fixUrl` carries `returnTo=<the MTB3A page>` (as the Tax Authority connect already does), and Malafat shows "Back to MTB3A" after the save. Without it, step 4 still works by returning to the tab.

### F2 Issue from an Owed or a payment
Unchanged drawer (MUT-570/661). Client and matter come from the Owed, fixed. Edges in F4 and F5; offline keeps everything and Try again resends with the same Idempotency-Key.

### F3 Free-standing document
Income › Documents › Issue a document → drawer: Client, then Matter (required). Picking a matter fills the client (`useMatterCascade`); changing the client clears a matter of another client. No "+ Add client": "Not listed? Add the client in Malafat." A client with no matters: "No matters for this client. Add it in Malafat." Submit without a matter: "Choose the matter."

### F4 Unavailable issue
- **Two-step off** (`TWO_STEP_REQUIRED`): the drawer opens; the banner at the top of the body says "Two-step sign-in is required to issue documents."; the form is inert; the footer's primary is Set up two-step sign-in (opens the MUT-710 drawer over this one, `?twoFactor=true`; on return, Issue). Session older than two-step: "Sign out and sign in again to issue." in the same banner.
- **Missing in Malafat** (`ISSUING_SETUP_INCOMPLETE` + `missing[]`):
  - Owed row (and the Documents page button's line): Issue reads "Missing in Malafat" in place; pressing it opens the drawer in this state.
  - Drawer: banner "Missing in Malafat" with the items listed (each a link to its own `fixUrl`); the form under it stays usable (the client, matter and lines are not lost); the footer is Cancel and Fix in Malafat (primary, opening the first item); after the re-read says ready, the same spot reads Issue the tax invoice (no disabled Issue beside it).
  - Save toast / SnackBar (MUT-722 hint on a Malafat firm): "Missing in Malafat: {first item}" with Fix in Malafat.
  - Bookkeeper: the same banner and list without links, one line "A partner completes this in Malafat.", footer Cancel only.
- **Role** is never a shown state (Submitters don't see the action); a mid-session role change gets the generic refusal and Me is re-read.

### F5 Invoiced record
Owed row: Invoiced chip + Issue a credit note. Drawer read-only with "Invoiced in tax invoice 1042. Corrected by a credit note." and the one action.

### F6 Issued
Document panel (`?doc=`): number, client, matter, amount, Download the original, Send, "Awaiting allocation number" until it arrives, Issue a credit note, Issue a similar document.

## 4. State inventory (44 states)

| Screen | States |
|---|---|
| Profile settings › Invoicing (portal + phone) | loading; ready to issue; required item missing (one); required items missing (several, across both groups); optional item not set; Tax Authority not connected / connected until date; updated in Malafat (from the next document); back from Malafat (re-read, row tinted); Bookkeeper view (no fix links); load failed; hidden for Submitter (11) |
| Fix in Malafat hand-off | portal new tab on the exact field; phone in-app browser sheet; Malafat sign-in first (Malafat's) (3) |
| Documents page (Issued tab) | loading; list; empty + Issue a document; button with "Missing in Malafat" line; hidden for Submitter; error (6) |
| Owed row | Issue; "Missing in Malafat" in place of Issue; Invoiced + credit note; Submitter: no action (4) |
| Issue drawer | from Owed (fixed client + matter); from payment; free-standing empty; matter fills client; client with no matters; client not listed; matter missing on submit; two-step off; session older than two-step; missing in Malafat (Partner, with fix); missing in Malafat (Bookkeeper, no fix); invoiced record; plan limit (existing); issuing (busy); unreachable; generic refusal (16) |
| Toast / SnackBar | issue offer; "Missing in Malafat: {item}" + Fix in Malafat (2) |
| Document panel | issued, awaiting allocation; allocation number received (2) |

## 5. Copy deck

Portal en / ar (Hebrew under MUT-686's pass; phone en + formal ar). (existing) = reused key. All new Arabic goes through `arabic-copy-pass` before build.

| Key | en | ar |
|---|---|---|
| managed | Managed in Malafat | يُدار في Malafat |
| fix | Fix in Malafat | أكمِل في Malafat |
| fixAria | Fix {item} in Malafat | أكمِل {item} في Malafat |
| backToMtb3a (Malafat's button, MAL-1671) | Back to MTB3A | العودة إلى متابعة |
| ready | Ready to issue | جاهز للإصدار |
| missingCount | {n} missing | {n} ناقصة |
| missing | Missing | ناقص |
| notSet | Not set | غير مضاف |
| missingInMalafat | Missing in Malafat | ناقص في Malafat |
| missingInMalafatItem (toast) | Missing in Malafat: {item} | ناقص في Malafat: {item} |
| askPartner | A partner completes this in Malafat. | يُكمله أحد الشركاء في Malafat. |
| updatedFrom | Updated in Malafat {date}, {time} · from the next document | حُدِّث في Malafat {date}، {time} · من المستند التالي |
| groupBrand | Firm branding | هوية المكتب |
| groupInvoicing | Invoicing | الفوترة |
| item.name | Firm name | اسم المكتب |
| item.address | Address | العنوان |
| item.phone · email · website | Phone · Email · Website | الهاتف · البريد الإلكتروني · الموقع |
| item.logo | Logo | الشعار |
| item.signature | Signature | التوقيع |
| item.stamp | Stamp | الختم |
| item.footer | Document footer | تذييل المستند |
| item.taxId | VAT file or company number (existing en) | رقم الملف الضريبي أو الشركة |
| item.dealerType | Dealer type | نوع المشتغل |
| item.legalName | Registered name | الاسم المسجّل |
| item.bank | Bank details | بيانات البنك |
| item.defaults | Document language and terms | لغة المستند وشروطه |
| item.numbering | Numbering (existing) | الترقيم (existing) |
| item.taxAuthority | Tax Authority (existing) | سلطة الضرائب (existing) |
| lang tags | Arabic · Hebrew · English | عربي · עברית · English |
| nextNumber | Next number | الرقم التالي |
| taConnected | Connected to the Tax Authority until {until}. (existing) | مرتبط بسلطة الضرائب حتى {until}. (existing) |
| taNot | Not connected | غير مرتبط |
| matter | Matter | الملف |
| matterSearch | Search matters | ابحث عن ملف |
| matterRequired | Choose the matter. | اختر الملف. |
| noMatters | No matters for this client. Add it in Malafat. | لا ملفات لهذا الزبون. أضفه في Malafat. |
| clientNotListed | Not listed? Add the client in Malafat. (existing) | الزبون غير موجود؟ أضفه في Malafat. |
| twoStepTitle / setUpTwoStep / signInAgain | (existing, MUT-710) | (existing) |
| invoiced | Invoiced in {document}. Corrected by a credit note. | صدرت عنه {document}، ويُصحَّح بإشعار دائن. |
| creditNote | Issue a credit note (existing) | إصدار إشعار دائن (existing) |
| unreachable | MTB3A couldn't be reached. Nothing was issued. | تعذّر الوصول إلى متابعة. لم يصدر أي مستند. |
| awaitingAllocation | Awaiting allocation number | بانتظار رقم التخصيص |

Copy notes for the Arabic pass: «أكمِل في Malafat» is used for "Fix" because every case is something not yet added («أصلِح» reads as repairing a fault); the pass decides. Malafat's own Arabic name for its Firm branding page should match «هوية المكتب» (check MAL). الزبون vs العميل: the drawer says الزبون, `clientInMalafat` says العميل; one should win (recommend الزبون).

## 6. Decisions

| # | Decision | Principle | Example |
|---|---|---|---|
| U1 | Missing items listed first, above the groups | Simplicity (the most important thing is the most obvious) | MUT-646 checklist showed what's left |
| U2 | Groups mirror Malafat's own sections (Firm branding, Invoicing) | Grouping & mapping (the person lands where the group says) | Malafat firm-branding tabs |
| U3 | Fix in Malafat on the row of the item, going to that field | Direct, specific labels; fewest decisions | research: one system of record (PracticePanther) |
| U4 | Portal opens a new tab; re-read on return; no polling, no toast | Survives interruptions; Calm; Feedback (completion shown on the row itself) | MUT-710 resume after step-up |
| U5 | Owed row reads "Missing in Malafat" where Issue was | Spatial consistency; Wayfinding | MUT-722 "Finish setup to issue" |
| U6 | The blocked drawer keeps the form usable (not inert) for missing items, inert for two-step | Agency (nothing typed is lost while the fix happens in another app); two-step stays as MUT-710 built it | Basel's "ask user to go back to Malafat to fix it" |
| U7 | Bookkeeper gets no fix links, one line naming who fixes it | Responsibility (never send someone to a page that will refuse them) | Malafat edit rights (Partners; Office admins for branding) |
| U8 | Missing is butter (attention), never rose | Feedback: warning, not error; one colour one meaning (DESIGN.md) | DESIGN.md colour roles |

## 7. /apple-design pass on the refined A

Findings, each with its principle. "Fix" = what the build must do.

1. **Wayfinding.** Leaving for Malafat must be visible before the press. Fix: the Fix in Malafat link carries the external-link icon (slot) and `aria-label` "Fix {item} in Malafat"; the portal opens a new tab so MTB3A's place is kept.
2. **Spatial consistency (§7, anchored origins).** The phone's in-app browser rises from the bottom and closes back down to the row that opened it; focus returns to that row's link.
3. **Feedback: completion.** On return, only the rows that changed tint once (`row-flash`, ~1 s); the status chip changes from "2 missing" to "1 missing" / "Ready to issue". No toast, no confetti (Delight comes from getting it right).
4. **Response.** The re-read on tab focus / sheet close shows the old values until the new ones arrive (no skeleton flash on the whole section); only the changed rows update.
5. **Simplicity, not minimalism.** Sixteen items is long; complete groups stay visible because "what will print" is the page's job, but missing items come first and the long values (address, footer) are one line with an ellipsis, full text on hover/long-press.
6. **Responsibility.** The letterhead preview prints exactly what the next document will carry, so a wrong address is caught before issuing, not after (an issued document only changes by credit note).
7. **Agency / forgiveness.** In the blocked drawer the client, matter and lines stay; Fix in Malafat never closes the drawer.
8. **Familiarity.** Same Invoicing row, same drawer, same banner slot (`hp-banner-warning`) as every other profile; only the words and the links change.
9. **Accessibility.** Fix links are at least 44px tall on the phone and listed in reading order after their item; Missing is said in words, never colour alone; per-language rows read "Address, Hebrew" to VoiceOver.
10. **Reduced motion (§14).** The row tint becomes a static highlight for 1 s; the phone browser sheet uses a cross-fade.
11. **Calm.** The toast hint on a Malafat firm keeps MUT-722's once-a-day rule.

## 8. Changes beyond Basel's own change (for the planner to state)

1. **Bookkeepers get no Fix in Malafat links** (U7). Malafat lets only Partners edit invoicing (and Partners and Office admins edit branding), so a Bookkeeper's link would land on a refusal. Needs `fixUrl` to be role-aware (server omits it for a Bookkeeper) or the apps to hide it by role. This is a small product call: a Bookkeeper sees what is missing and who fixes it, not a link.
2. **The blocked drawer keeps the form usable for missing items** (U6). Picked A had the form inert under the banner. Two-step stays inert as picked. Reason: the fix now happens in another app, and the person should not retype the document.
3. **Missing items are listed first** above the two groups, and optional empty items read "Not set" with the same link (Basel asked only for missing ones; "Not set" items have no other way to be added).
4. **`returnTo` on `fixUrl`** and a "Back to MTB3A" button in Malafat (MAL-1671 addition). Without it, the flow still works by returning to the tab.
5. **Defaults (document language, prices include VAT, payment terms)** sit in the Invoicing group (brief point 7 has Malafat write them through MAL-1607).

Unchanged from what Basel picked: the Invoicing section stays in its usual row, free-standing starts from Documents with Client then Matter, two-step shows in the drawer's banner, the Owed row names the reason, and Submitters see nothing.

## 9. Other conflicts and gaps (for the planner)

1. `profileSections.ts` shows Invoicing to owners only; Bookkeepers on a Malafat firm must see it read-only.
2. `IssueDocumentDrawer.tsx`'s blocked state links to `/p/$id/you/invoicing` (MTB3A's own setup, an old path since MUT-1657). On a Malafat firm the action is Fix in Malafat from `missing[].fixUrl`.
3. MUT-722: `invoicingAvailable` and `setup_hint_gate.dart` exclude Malafat firms; on a Malafat firm the hint names the first missing item and links to Malafat.
4. No "+ Add client" in the drawer on a Malafat firm.
5. Two-step for people who sign in only with Malafat must work in MUT-710's drawer, or the two-step fix leads nowhere. Verify before build.
6. `ROLE` refusal is never a shown state.

History: alternatives offered on 2026-12-11 were A "In place" (picked), B "On the matter" (matter-row entry; the action carries the reason; status-only setup row) and C "One Malafat place" (one grouped Malafat section; matter-first search; fully usable drawer with the fix in the footer). From B, only the Owed row's in-place reason was kept.

## 10. Placeholders for the moments pass

- `[icon: external-link]` beside Fix in Malafat: check the generated set; `MalafatMark` exists.
- `[icon: tax-invoice]`, `[icon: receipt]`, `[icon: credit-note]` on document rows; `[icon: lock]` exists (`LockIcon`).
- `[D? still/motion: doc-issued]`: MUT-570 batch 2 has it; reuse.
- Logo, signature and stamp are the firm's own images from Malafat, shown on the logo plate (`--hp-logo-plate`), not brand art.
