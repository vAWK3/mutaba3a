# MUT-713 UX: invoicing on Malafat firms (portal and phone)

ux-architect, epic-ops, 2026-12-11. Inputs: `shape.md`, `research.md`, `DESIGN.md`, MUT-570 / MUT-646 / MUT-661 / MUT-722 / MUT-710 designs, `IssueDocumentDrawer.tsx`, `profileSections.ts`, phone `issue_offer_gate.dart`, `setup_hint_gate.dart`, `profile_details_screen.dart`.
Wireframes: `wireframes.html` (one file; alternatives A/B/C, portal and phone side by side, en/ar, light/dark, 10 screens each).

Settled rules (not reopened): Partners (OWNER) and Bookkeepers (BOOKKEEPER) issue; Submitters see no documents and no issue action. An invoiced record changes only by a credit note. Setup is edited only in Malafat; MTB3A shows it read-only, "Managed in Malafat" with "Open in Malafat". Firm details come from Malafat and apply to the next document. Free-standing documents need a client and a matter (الملف). Portal and phone use MTB3A's two-step (MUT-710). Refusal reasons: `two_step_required`, `setup_incomplete`, `invoiced_record`, `role`.

## 1. Information architecture

| Object | en | ar | Where it lives |
|---|---|---|---|
| Issued document | Document | المستند | Income › Documents (Issued tab); a client's Documents tab; the document panel (`?doc=`) |
| Document types | Tax invoice · Tax invoice-receipt · Receipt · Credit note | فاتورة ضريبية · فاتورة ضريبية وإيصال · إيصال · إشعار دائن | the issue drawer's type control |
| Matter | Matter | الملف | Client page › Matters table; the issue drawer's matter field (required on a free-standing document of a Malafat firm) |
| Invoicing setup | Invoicing | الفوترة | profile settings page `/p/$id/profiles/$editId/invoicing`; phone Profile › Invoicing. Read-only on a Malafat firm |
| Malafat-managed mark | Managed in Malafat | يُدار في Malafat | one line with the Malafat mark and "Open in Malafat" (`فتح في Malafat`) |

Entry points to issuing on a Malafat firm (Partner and Bookkeeper only):
1. The save toast / SnackBar offer after recording an Owed or a payment (MUT-648/661, unchanged).
2. The Owed row's Issue action, and "Record a payment and issue" on an Owed (MUT-661).
3. A free-standing document: decision 2, differs by alternative.
4. The document panel's Issue a credit note (the only way to change an invoiced record).
5. Malafat itself (MAL tickets; not drawn here).

Submitter: no Documents tab, no Issue on any row, no offer in the toast, no Invoicing row on the profile page. Nothing says why: they never see the feature (settled rule).

## 2. Journey

- **Partner, Nazareth, after a hearing (desk, 17:40).** Opens the portal on the firm, Customers › Sami Khoury › Matters › "Khoury v. insurer 2026/114", issues a tax invoice for the hearing fee ₪3,000 + VAT. The PDF goes to the client on WhatsApp. Malafat shows the document on the matter by webhook within seconds.
- **Bookkeeper, month end (desk).** Income › Owed, retainers due on five matters; each row's Issue opens the drawer with the client, matter and amount fixed; Issue the tax invoice; next row. First time only: two-step sign-in is off, so the first drawer says so and offers Set up two-step sign-in.
- **Partner, corridor of the Haifa court (phone).** A client pays ₪2,360 by cheque. Records the payment on the Owed; the SnackBar offers the tax invoice-receipt; one tap issues it.
- **Correcting.** The bookkeeper spots a wrong amount on tax invoice 1042. The Owed row says it is invoiced; the only action is Issue a credit note, prefilled from 1042.
- **Setup changed in Malafat.** The firm moved office. The partner edits the address in Malafat. MTB3A's Invoicing section shows "Updated in Malafat 11 Dec, 14:05 · from the next document". Document 1042 keeps the old address.

## 3. Flows

### F1 Read the invoicing setup (decision 1)
Partner/Bookkeeper opens the profile chip › the firm's settings › Invoicing (portal) or Profile › Invoicing (phone). Sees status (Ready to issue / Setup unfinished in Malafat with what is missing), the letterhead as Malafat set it, next numbers, dealer type, Tax Authority connection. One action: Open in Malafat (new tab on the portal; the browser / Malafat app on the phone). Edges: load failed → "The invoicing setup could not be loaded" + Try again (existing). Submitter: no row. Note: today `profileSections.ts` shows Invoicing to owners only; a Bookkeeper must see it read-only on a Malafat firm (build change).

### F2 Issue from an Owed or a payment
Unchanged drawer (MUT-570/661). On a Malafat firm the client and the matter come from the Owed and are fixed. Edges: two-step off (F4), setup unfinished (F4), invoiced (F5), offline (the drawer keeps everything, banner "MTB3A couldn't be reached. Nothing was issued." + Try again with the same Idempotency-Key).

### F3 Free-standing document (decision 2)
- A: Income › Documents › Issue a document → drawer; first card Client then Matter (required). Picking a matter fills the client (existing `useMatterCascade`). Client change clears a matter of another client.
- B: Customers › client › Matters table → the matter row's Issue → drawer with client + matter fixed in its header. Documents page's Issue a document opens the same drawer with the matter field first.
- C: Income › Documents › Issue a document → drawer opens on a matter search pane (recent matters first, client under each); picking one swaps to the form with "Matter · Client" in the header (pane swap, no drawer on a drawer).
Edges (all): client not listed → "Not listed? Add the client in Malafat." (no + Add client on a Malafat firm); a client with no matters → "No matters for this client. Add it in Malafat."; matter missing on submit → "Choose the matter.".

### F4 Unavailable issue (decision 3)
Reasons shown: two-step off (`two_step_required`), session older than two-step (`enrolled`), setup unfinished in Malafat (`setup_incomplete`, with the missing steps). Not shown: `role` (Submitters never see the action; a role changed mid-session gets the generic refusal and the page re-reads Me).
- A "Say it in the drawer": the drawer opens, the banner slot at the top of the body states the reason, the form sits under it inert, the footer's primary is the fix (Set up two-step sign-in / Open in Malafat).
- B "Say it at the button": the Issue action itself reads the reason where it stands (Documents page button gets a reason line; the Owed row's Issue reads "Two-step sign-in needed" / "Setup unfinished in Malafat"; the toast offer carries the reason as its detail line like MUT-722). Pressing goes straight to the fix; the drawer never opens blocked.
- C "Write now, fix before issuing": the drawer opens fully editable; the footer shows the reason as one line and the primary becomes the fix. Two-step opens over the drawer (`?twoFactor=true`, MUT-710) and returns to Issue the tax invoice with everything kept. Setup unfinished: Open in Malafat, Issue disabled, the drawer stays filled in this tab.

### F5 Invoiced record
Owed row and its drawer show «صدرت عنه الفاتورة الضريبية 1042» as a fact with one action, Issue a credit note (prefilled from 1042). Edit fields are read-only (existing `readOnly` drawer). Credit note on a tax invoice-receipt is one action covering both parts.

### F6 Issued
Document panel (`?doc=`): number, client, matter, amount, Download the original, Send; allocation number status "Awaiting allocation number" while pending (never printed as valid until it arrives); Issue a credit note; Issue a similar document.

## 4. State inventory (42 states)

| Screen | States |
|---|---|
| Profile settings › Invoicing (portal + phone) | loading; ready to issue; setup unfinished in Malafat (lists missing steps); Tax Authority not connected; Tax Authority connected until date; updated in Malafat (from the next document); load failed; hidden for Submitter (8) |
| Documents page (Issued tab) | loading; list; empty ("No documents issued on this profile yet." + Issue a document); B only: issue button with reason line (two-step / setup); hidden for Submitter; error (6) |
| Client page › Matters | matters listed with Issue (B); a matter already fully billed; no matters ("No matters with fees on this client yet."); Submitter: no Issue (4) |
| Owed row | can issue; invoiced (credit note only); B only: reason in place of Issue; Submitter: no action (4) |
| Issue drawer | from Owed (client+matter fixed); from payment (invoice-receipt / receipt); free-standing empty; matter picked fills client; client with no matters; client not listed; matter missing on submit; C: matter search pane; two-step off; session older than two-step; setup unfinished in Malafat; invoiced record; plan limit (existing); issuing (busy); offline/unreachable; generic refusal (role changed) (16) |
| Toast / SnackBar offer | offer; B: reason detail + fix action (2) |
| Document panel | issued, awaiting allocation; allocation number received (2) |

## 5. Copy deck

Portal en / ar (Hebrew portal strings follow under MUT-686's pass; phone uses en + formal ar). Reused strings are marked (existing).

| Key | en | ar |
|---|---|---|
| managed | Managed in Malafat | يُدار في Malafat |
| openInMalafat | Open in Malafat | فتح في Malafat |
| ready | Ready to issue | جاهز للإصدار |
| unfinished | Setup unfinished in Malafat | الإعداد غير مكتمل في Malafat |
| missing | Missing: {steps} | ينقص: {steps} |
| updatedFrom | Updated in Malafat {date}, {time} · from the next document | حُدِّث في Malafat {date}، {time} · من المستند التالي |
| nextNumber | Next number | الرقم التالي |
| taConnected | Connected to the Tax Authority until {until}. (existing) | مرتبط بسلطة الضرائب حتى {until}. (existing) |
| taNot | Not connected to the Tax Authority | غير مرتبط بسلطة الضرائب |
| matter | Matter | الملف |
| matterSearch | Search matters | ابحث عن ملف |
| matterRequired | Choose the matter. | اختر الملف. |
| noMatters | No matters for this client. Add it in Malafat. | لا ملفات لهذا الزبون. أضفه في Malafat. |
| clientNotListed | Not listed? Add the client in Malafat. (existing) | الزبون غير موجود؟ أضفه في Malafat. |
| issueOnMatter | Issue | إصدار |
| twoStepTitle | Two-step sign-in is required to issue documents. (existing) | الدخول بخطوتين مطلوب لإصدار المستندات. (existing) |
| twoStepShort (B row) | Two-step sign-in needed | يلزم الدخول بخطوتين |
| setUpTwoStep | Set up two-step sign-in (existing) | إعداد الدخول بخطوتين (existing) |
| invoiced | Invoiced in {document}. Corrected by a credit note. | صدرت عنه {document}، ويُصحَّح بإشعار دائن. |
| creditNote | Issue a credit note (existing) | إصدار إشعار دائن (existing) |
| unreachable | MTB3A couldn't be reached. Nothing was issued. | تعذّر الوصول إلى متابعة. لم يصدر أي مستند. |
| awaitingAllocation | Awaiting allocation number | بانتظار رقم التخصيص |

Copy notes for the Arabic pass (`arabic-copy-pass`): the portal says الزبون in the issue drawer but العميل in `clientInMalafat`; one word should win (recommend الزبون, the common word the drawer uses). Law offices say موكّل; not used, since the portal is for every kind of business (memory: matter stays الملف, not legal-specific). "Malafat" stays in Latin inside Arabic strings, as today.

## 6. Alternatives

| | A "In place" | B "On the matter" | C "One Malafat place" |
|---|---|---|---|
| Thesis | Everything stays where it already is; the Malafat firm only changes what the familiar screens say. | Issuing starts from the object the firm thinks in, the matter, and every action says why before you press it. | One place says "this belongs to Malafat"; issuing is matter-first from Documents, and nothing stops you writing. |
| D1 setup | Invoicing section in its usual row, the same five steps and letterhead shown read-only, "Managed in Malafat · Open in Malafat" at its top | Invoicing row shows status only ("Ready to issue · Managed in Malafat"); opens a read-only drawer (phone: sheet) with the letterhead and facts | No Invoicing row; one "Malafat" section on the profile page groups office details, members and invoicing, one Open in Malafat |
| D2 free-standing | Documents › Issue a document; drawer with Client then Matter (cascade) | Client › Matters row › Issue (matter + client fixed) | Documents › Issue a document; drawer opens on a matter search, client follows |
| D3 unavailable | Banner at the top of the drawer, form inert, footer = fix | The action itself carries the reason and goes to the fix; drawer never opens blocked | Drawer fully usable; footer says the reason, primary = fix, then Issue |
| Best at | Familiarity, least new code (reuses `TwoFactorIssuingPrompt`, `hp-issue-blocked`, the setup page) | Fewest dead ends; matches how a law office works | Survives interruptions; one mental model of "Malafat owns this" |
| Costs | A drawer can open just to say "not yet" | Two entry points to the drawer to keep in sync; row text changes per state; a 375 px row has little room for a reason | Bookkeepers can write a full document they can't issue yet; a new grouped section to maintain |
| Learns from | MUT-570/646 as built; Morning (Green Invoice) settings stay one place | Clio (bill from the matter); MUT-722 "Finish setup to issue" kept in place | PracticePanther (one system of record shown once); MUT-710 resume after step-up |

## 7. Recommendation: A, with one borrowing from B

A. It changes the fewest places people already know (**Familiarity**: the Invoicing row, the Documents button and the drawer stay where they are and behave the same on every profile). The drawer's banner slot is the portal's one place for "why this can't go through" (**Feedback: warning**), and it already holds the two-step prompt (MUT-710), so a Malafat firm adds a reason to an existing slot rather than a new pattern (**Simplicity**). The matter is a required field beside the client using the cascade that exists (**Grouping & mapping**: the matter sits next to the client it belongs to; picking a matter fills the client, one fewer decision).

Borrow from B for the Owed row only: keep MUT-722's "spot keeps its place" rule, so on a Malafat firm with setup unfinished the row's Issue reads "Setup unfinished in Malafat" instead of opening a drawer that can only refuse (**Spatial consistency**, **Wayfinding**). The planner can offer this as A+ if Basel wants it; the wireframes draw pure A.

Why not B as a whole: a matter-row entry is a second path to the same drawer and the portal's Matters table is not on the phone's main path (**Purpose**: Documents and the Owed row already cover the jobs). Why not C: letting a bookkeeper fill a whole document that then can't be issued until someone else finishes the setup in Malafat spends their time for nothing (**Responsibility**), and folding invoicing into a Malafat card moves a row people already know (**Familiarity**).

## 8. Conflicts and gaps found (for the planner)

1. `profileSections.ts`: the Invoicing section shows only when `owner`; a Bookkeeper on a Malafat firm must see it read-only (A and B). Build change, no product question.
2. `IssueDocumentDrawer.tsx`'s blocked state links to `/p/$id/you/invoicing` (MTB3A's own setup, and an old path since MUT-1657). On a Malafat firm the action must be Open in Malafat.
3. MUT-722: `invoicingAvailable` and the phone's `setup_hint_gate.dart` exclude Malafat firms on purpose; on a Malafat firm the save-moment hint must point to Malafat, not to MTB3A's setup.
4. The issue drawer's "+ Add client" must not show on a Malafat firm (clients are managed in Malafat); use `clientInMalafat`.
5. Open in Malafat needs a Malafat deep link per section (setup, client, matter) from the firm's office address: MAL ticket.
6. Two-step for people who sign in only with Malafat (no MTB3A password): MUT-710's Set up two-step must work for them, or the drawer's fix leads nowhere. Verify before build.
7. `issuing_refused.reason = role` is never shown as a state, by rule (Submitters don't see the action). Only a mid-session role change hits it; the generic refusal plus a Me refresh covers it.
8. No flow conflicts with "no money totals on home": nothing here adds to Home.

## 9. Placeholders for the moments pass

- `[icon: tax-invoice]`, `[icon: receipt]`, `[icon: credit-note]` on document rows: check the generated set first.
- `[icon: lock]` exists (`LockIcon`); `[icon: external-link]` for Open in Malafat: check the set; `MalafatMark` exists.
- `[D? still/motion: doc-issued]`: Claude Design batch 2 already has the issued moment (MUT-570); reuse.
