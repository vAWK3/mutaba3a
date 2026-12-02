# MUT-1 UX: settling several entries, applying received money, statement periods

**Picks (Basel, 2026-12-02):** Q1 = **A** (this document's F1/F2). Q2 = **C + B**: C's month grid (All / This year / Range, Levantine months, year stepper) plus B's From/To fields under it, so a range can span years and be refined to the day; From after To shows "Start is after end" and blocks (B's state). Same control on the phone (MUT-1026). The portal drawer is MUT-1025 (split from MUT-85).

epic-ops ux-architect, 2026-12-02. Tickets: MUT-85 (portal + server), MUT-411 (phone), MUT-412 (apply unapplied money, both), MUT-802 (phone CSV), MUT-803 (portal period).
Inputs: `research.md`, the planner's Shape, the MUT-85 plan (D1–D6, DR1–DR17), code read on plan/mut-1 (mini-crm 65391c9c) and mutaba3a-flutter main (1981dfc9).
Wireframes: `wireframes-settle.html` (Q1), `wireframes-statement-period.html` (Q2). Both open offline; `?alt=B&lang=en&theme=dark&state=excess&flow=2&client=ramallah&w=375` jumps to a state.
**Assets: no new assets.** Every placeholder reuses something that exists (scene `ledger-empty` MUT-774, statement layout glyphs MUT-665, Recent received/owed icons, the restrained save pop MUT-338/351). No `claude-design-brief.md`.

## 1. Information architecture

| Object | ar | en | he (glossary, MUT-683) | Notes |
|---|---|---|---|---|
| Owed entry (ADJUSTMENT receivable) | مستحق / قيد | Owed / entry | חוב / רשומה | "قيد" in counts ("يغطي 3 قيود"), "مستحق" as the kind |
| Payment (one transfer) | دفعة | Payment | תשלום | One payment, N allocations (MUT-85 D1) |
| Allocation (a payment's share on one entry) | ما سدّده | what it paid | שיוך | Never shown as a noun in UI; rows say "مدفوع بالكامل" / "₪2,000 الآن · يبقى ₪1,000" |
| Unapplied Received | غير مخصّص | Not yet applied | לא משויך | Matches the existing strip label `hosted.client.unallocated` (غير مخصّص بعد) and Recent `recentBadgeUnallocated` |
| Apply (verb) | تخصيص | Apply | שיוך | |
| Tax-invoice Owed (origin ISSUED_DOCUMENT) | بفاتورة ضريبية | With a tax invoice | בחשבונית מס | Not in the lump sum (ADR-280.4); own per-row "إصدار إيصال" |
| Future Owed | غير مستحق بعد | Not owed yet | טרם לתשלום | Listed last, unselected (MUT-85 D3) |
| Statement period | الفترة | Period | תקופה | |

**Where it lives.**
- Portal: client page (`ClientDetailPage`), tab **Ledger card** (default). Settling and applying happen on the client, never in a global list. The per-currency strip (with "Not yet applied") is now on the **Details** tab, not the page header, so MUT-85's DR15 button spot is gone (see §7).
- Phone: client screen (`customer_screen.dart`): the actions bar's **Record payment** (replaces `OpenOwedPicker`, Q4) and the Ledger card tab. Recent shows the result.
- Statement: portal Ledger card → "Statement" → `StatementDrawer`; phone client screen ⋯ → Statement → `SendStatementSheet`.

**Entry points.**
| Moment | Surface | Entry |
|---|---|---|
| Reading the bank statement at the desk | portal | Client page header "تسجيل دفعة" (A); Ledger card "تحديد" (B); Add income → Received (C) |
| "حوّلتلك المبلغ" on WhatsApp, out of the office | phone | Client screen "تسجيل دفعة" (A/B); keypad Received + client (C) |
| Logged "Received ₪500" earlier without knowing what for | both | The "₪500 غير مخصّص · تخصيص" pill on the ledger card (A), the loose line's "تخصيص" (B), a match card (C) |
| A row on the ledger card | portal | Unchanged: an open Owed row still opens the single-entry RecordPaymentDrawer |
| "Send me October" | both | Statement drawer / sheet, period control (Q2) |

## 2. Journey

1. **First time.** The client has three open entries. The owner opens the client, sees the balance, taps Record payment. The amount field already holds what the due entries add up to, everything due is selected, oldest first. She types the bank figure (₪7,400); the rows below say which are paid in full and which one is partly paid. Save. One credit line appears on the ledger card with its split; Recent on her phone shows one row "يسدّد 3 مستحقات".
2. **The hundredth time.** Open client, Record payment, type amount, Save: three actions, no reading. The rows are only read when the amount does not land on an entry boundary.
3. **Money logged earlier.** On the phone keypad she logged "Received ₪500" for the client. The ledger card shows "₪500 غير مخصّص". At the desk (or later on the phone) she taps it; the same drawer opens with the ₪500 as its source, already spread over the oldest entry. Apply. Nothing is counted twice because the second recording never happens: the loose money is the source, not a warning.
4. **The accountant** (view-only, not the owner) sees the same ledger lines and splits, no actions.
5. **Statement.** The client asks for October. Statement → Period → تشرين الأول → Open PDF. The file is named for the period.

## 3. Flows (recommended A; B and C differ only at the entry and the list, see the wireframe page)

### F1 Record one transfer that pays several entries (MUT-85 portal, MUT-411 phone)
1. Client page → "تسجيل دفعة" (portal: header, beside "إضافة دخل"; phone: actions bar). Shown only when the profile can settle (`canSettle` / `access.recordMoney`) and something is owed.
2. Drawer (portal, 480 px, from the inline-end edge it returns to) / sheet (phone, large detent, from the button).
   - Title: "تسجيل دفعة · ₪10,200 متبقٍ" (everything open in that currency, tax-invoice rows included so it matches the ledger balance plus unapplied).
   - Currency segment when the client has more than one (one payment = one currency, never summed).
   - Source switch, only when this client has unapplied money in this currency: "تحويل جديد" | "₪500 · مستلم 28 تشرين الثاني".
   - Amount (Plex Mono, `dir=ltr`), Paid on (today, backdate allowed, never future), Method (Bank default, DR11).
   - "إصدار المستندات" switch (MUT-661's control, on by default) where the profile issues, in ILS, client preference not "No document" (Q3 = C).
   - One live line (`role=status`): "يغطي 3 قيود" / over / select one.
   - Entries this payment covers: due entries oldest first by due date (MUT-85 D2), all selected; "غير مستحق بعد" sub-list unselected; "بفاتورة ضريبية" sub-list without checkboxes, each with "إصدار إيصال".
   - Each selected row's outcome under its title: "مدفوع بالكامل" / "₪2,000 الآن · يبقى ₪1,000" / "لا يصله المبلغ"; unselected "غير محدد".
3. Amount model = MUT-85 DR7: untyped follows the selection; typed stays put and fills selected rows oldest first.
4. Save "تسجيل ₪7,400" → drawer closes to its trigger → quiet toast "تم تسجيل الدفعة · ₪7,400 · 3 قيود" with one line per entry: "أتعاب تشرين الأول · فاتورة ضريبية/إيصال 2051", "تجهيز التقارير السنوية · دون مستند", or "… · بانتظارك في «للإصدار»" for a held/failed one → the new ledger line flashes (the 'owed' flash moves from the gone Receivables tab to the ledger card line, replacing DR10's "Show"). No Undo (§6 U7).

**Edges.**
| Edge | Behaviour |
|---|---|
| Nothing owed | No button. Phone keeps today's fallback (Capture as Received for the client). A deep link opens the drawer with "لا شيء مستحق على هذا العميل" + Close. |
| One entry only | Same drawer, one row; it behaves as today's single drawer. (Portal row click still opens the single drawer.) |
| Partial last | Last selected row says "₪2,000 الآن · يبقى ₪1,000". No extra sentence. |
| Excess | Save disabled; live line "يزيد ₪600 على القيود المحددة" + one link: "حدّد قيوداً أخرى" when unselected rows exist, else "سجّل الزيادة ₪600 مبلغاً مستلماً" (opens Received for the client, MUT-85 DR8). No credit (MUT-6 D1). |
| Future entry selected and partly reached | "… · ₪1,000 مستحق من اليوم" (DR13, shortened). |
| Multi-currency client | Currency segment at the top; switching re-reads that currency's entries; amount resets. |
| Loading | Drawer opens at once with title "تسجيل دفعة", skeleton amount + rows, Save disabled (DR4). |
| Save failed (network/5xx) | Banner "تعذّر الحفظ. حاول مرة ثانية." above the amount; everything kept; retry reuses the same idempotency key (MUT-709). |
| 409 changed meanwhile | Re-read; ids still open keep their selection, new rows arrive unselected with "جديد", paid-elsewhere rows leave; banner `role=alert` "دُفع قيد واحد من مكان آخر. راجع واحفظ مجدداً."; an untyped amount re-totals (DR6). |
| Offline (phone) | The sheet opens from the cached ledger; a "غير متصل" status line; the Save button reads "غير متصل" and is disabled. The typed amount and selection stay as a draft and the sheet is live again when the connection returns. No queued settle: allocations against a stale list are what 409 guards. |
| View-only accountant / non-owner / read-only profile | No Record payment, no source pill action; ledger shows "للاطلاع فقط" and the splits. |
| Undo | None after a lump-sum save or apply (planner, 2026-12-02): an allocated payment can't be deleted today, documents are issued by default (Q3 = C) and issuing is never undone. Correction is the existing reverse/edit path. The saved toast stays quiet and has no action. |
| Documents (Q3 = C, Basel 2026-12-02) | One document per entry in the same step. The drawer/sheet carries MUT-661's single control "إصدار المستندات" / "Issue documents", on by default, under date and method; shown only where the profile issues, in ILS, and the client's preference isn't "No document". Each selected row that receives money shows what it gets: "فاتورة ضريبية/إيصال" (preference On payment; the type follows the client's preference) or "دون مستند" for an entry marked not-for-invoice. Saved toast reports per entry; a held or failed document says "بانتظارك في «للإصدار»" and the money is kept (ADR-280.3). Switched off, nothing is issued and the entries wait in To issue as today. Tax-invoice Owed stay in their own sub-list with "إصدار إيصال". |

### F2 Apply money already received (MUT-412, portal and phone)
1. Ledger card pill "₪500 غير مخصّص · 28 تشرين الثاني · تخصيص" (portal: in the card controls; phone: above the lines). Or the source switch inside F1's drawer.
2. Same drawer, title "تخصيص مبلغ مستلم"; amount shown, not editable, with its date; no date or method fields (the money already has them).
3. Selection defaults as F1; the fixed amount fills oldest first. Leftover is allowed here: "يبقى ₪200 غير مخصّص" (the Received stays partly applied; nothing new is created).
4. Save "تخصيص ₪500" → quiet toast "تم التخصيص · ₪500 · قيد واحد" with its per-entry document line; the loose chip on its ledger line becomes the split. Documents: money that already has its document (e.g. a receipt issued at capture) issues nothing new and shows no control; money without one gets the same "إصدار المستندات" control.
Edges: as F1 (409, offline, view-only; no Undo). Several loose Received in one currency: the pill names the oldest and a count ("₪500 غير مخصّص +1"); the source switch lists each.

### F3 How one payment shows afterwards (all alternatives)
- **Ledger card (portal and phone):** one credit line "دفعة PAY-0042 · ₪7,400", with indented lines under it: "↳ أتعاب تشرين الأول · مدفوع بالكامل · ₪3,000". Each Owed line it reached gets a chip "مدفوع · PAY-0042". Balance math unchanged.
- **Phone Recent:** one row (client, ₪7,400, "يسدّد 3 مستحقات"); its details sheet lists the split. Owed rows it reached say "مدفوع · PAY-0042". Needs `settlesOwedIds` on the feed (MUT-85 D4 / MUT-411).
- **CSV/PDF statement:** one payment line; the split is an accountant-PDF detail (planner: optional).

### F4 Statement period (MUT-803 portal, MUT-1026 phone; picked C + B; MUT-802 adds Spreadsheet to the phone sheet)
1. Drawer/sheet opens on the ledger card's period. Format cards (للعميل / للمحاسب / جدول بيانات).
2. Period: "كل الحركات" · "هذه السنة" · "نطاق" chips over a month grid for the year (‹ 2026 ›), Levantine names. One tap = that month; with "نطاق" on, a second tap extends; a second tap before the first orders itself (no error state).
3. Result row: client · "من 1 تشرين الأول 2026 إلى 31 تشرين الأول 2026" · opening balance · file name `statement-<client>-2026-10-01_2026-10-31.pdf`.
4. Empty period with zero opening: "لا حركات في هذه الفترة", Open disabled (existing rule, Basel 2026-11-29).
5. Current month = to today; months after this one are not offered.
6. (B, picked with C) From / To fields under the grid show the chosen days; picking months fills them; editing sets a day-precise range in any year; From after To: "تاريخ البداية بعد تاريخ النهاية" and Make/Download disabled; a future To is capped at today.
7. A Range tap in another year (year stepper) spans years, ordered whichever tap comes first.

## 4. State inventory

| Screen | States |
|---|---|
| Settle drawer / sheet (A) | loading · ready (untyped) · typed covers · partial last · excess blocked · nothing selected · only future entries (no figure in title, empty amount) · nothing owed · saving · failed · 409 stale · offline (phone) · >200 entries ("نعرض أقدم 200") |
| Apply (same drawer, source = Received) | ready · leftover stays · nothing selected · saving · failed · 409 · offline |
| Ledger card | normal · loose pill · flash after save · view only · empty (scene ledger-empty) · loading |
| Toast / snackbar | saved · applied · each with per-entry documents (issued number / دون مستند / بانتظارك في «للإصدار»); no action |
| Recent | lump-sum row · details split · loose row (badge "غير مخصّصة") |
| Statement drawer / sheet | default · range · reversed picks (ordered) · empty period · making (existing) · failed (existing) |

## 5. Copy deck (ar formal MSA first, then en; amounts in `<bdi dir=ltr>`, Levantine months, Latin digits)

| Key | ar | en |
|---|---|---|
| button | تسجيل دفعة | Record payment |
| titleLeft (reuse `hosted.settle.titleLeft`) | تسجيل دفعة · {amount} متبقٍ | Record payment · {amount} left |
| applyTitle | تخصيص مبلغ مستلم | Apply received money |
| source.new | تحويل جديد | New transfer |
| source.received | مستلم {date} | Received {date} |
| amount | المبلغ المستلم | Amount received |
| paidOn / method (reuse) | تاريخ الدفع / طريقة الدفع | Paid on / Method |
| legend | القيود التي تغطيها الدفعة | Entries this payment covers |
| legendApply | القيود التي يسدّدها المبلغ | Entries this money pays |
| due (reuse) | الاستحقاق {date} | due {date} |
| futureHeading | غير مستحق بعد | Not owed yet |
| countsFrom | يُحتسب من {date} | Counts from {date} |
| taxHeading | بفاتورة ضريبية | With a tax invoice |
| issueReceipt | إصدار إيصال | Issue receipt |
| outcome.full (reuse) | مدفوع بالكامل | Paid in full |
| outcome.partial | {now} الآن · يبقى {left} | {now} now · {left} still owed |
| outcome.notReached | لا يصله المبلغ | Not reached |
| outcome.skipped | غير محدد | Skipped |
| outcome.futurePartial | {rest} مستحق من اليوم | {rest} owed from today |
| live.covers | يغطي {n} (قيداً واحداً / قيدين / 3 قيود / 11 قيداً) | Covers {n} entries |
| live.over | يزيد {excess} على القيود المحددة | {excess} more than the selected entries owe |
| live.selectMore | حدّد قيوداً أخرى | Select more entries |
| live.recordExtra | سجّل الزيادة {excess} مبلغاً مستلماً | Record the extra {excess} as received |
| live.selectOne | حدّد قيداً واحداً على الأقل | Select at least one entry |
| live.leftLoose | يبقى {x} غير مخصّص | {x} stays unapplied |
| save | تسجيل {amount} | Record {amount} |
| apply | تخصيص {amount} | Apply {amount} |
| loosePill | {amount} غير مخصّص | {amount} not yet applied |
| looseAction | تخصيص | Apply |
| saved | تم تسجيل الدفعة · {amount} · {n} | Payment recorded · {amount} · {n} entries |
| applied | تم التخصيص · {amount} · {n} | Applied · {amount} · {n} entries |
| issueDocs | إصدار المستندات | Issue documents |
| doc.taxInvoiceReceipt (reuse ledger type) | فاتورة ضريبية/إيصال {number} | Tax invoice-receipt {number} |
| doc.none | دون مستند | No document |
| doc.held (reuse settle.issue.held wording) | بانتظارك في «للإصدار» | Waits in To issue |
| offline | غير متصل | Offline |
| stale | دُفع {n} من مكان آخر. راجع واحفظ مجدداً. | {n} entry was paid elsewhere. Check and save again. |
| failed | تعذّر الحفظ. حاول مرة ثانية. | Couldn't save. Try again. |
| nothingOwed | لا شيء مستحق على هذا العميل | Nothing owed by this client |
| newTag | جديد | New |
| capped | نعرض أقدم 200 | Showing the oldest 200 |
| ledger.paidBy | مدفوع · {payment} | Paid · {payment} |
| recent.pays | يسدّد {n} (مستحقاً واحداً / مستحقين / 3 مستحقات) | Pays {n} entries |
| statement.lastMonth (portal, new) | الشهر الماضي | Last month |
| statement.range | نطاق | Range |
| statement.thisYear / all (reuse) | هذه السنة / كل الحركات | This year / All movements |
| statement.opening | الرصيد الافتتاحي {amount} | Opening balance {amount} |

Removed from MUT-85's DR14 table (explainer lines, against the 2026-11-26 minimal-copy rule): `honest` (DR3), `unapplied` (DR9/D8 notice), `context` line. "Tick" wording becomes "حدّد / Select".

## 6. Decisions (principle + research example)

| # | Decision | Principle | Research |
|---|---|---|---|
| U1 | **Recommend A** for Q1: one drawer/sheet, amount first, for both F1 and F2 | Fewest decisions; familiarity (same object on portal and phone); simplicity, not minimalism | Zoho Books / Wafeq / Qoyod: payment entry with an allocation list; it is the model every app with this feature converged on |
| U2 | Unapplied money is a **source** in the same drawer, not a warning | Agency + responsibility: prevent the double count by structure, not text | QBO/Xero failure mode: credits pile up unseen; FreshBooks preselects the credit when adding a payment |
| U3 | Oldest first, everything due selected, amount fills in order, last may be partial | Nothing to set up; predictable | Daftra and QBO Desktop auto oldest-first; MUT-85 D2 |
| U4 | Excess blocked with one way forward (select more / record extra as received) | Feedback: warn before, validate inline; no stray credit | Wafeq blocks save until balanced; QBO "unneeded credit" complaints |
| U5 | Tax-invoice entries listed in their own sub-list with "إصدار إيصال", not selectable | Understanding: the drawer total matches the ledger balance, so nothing looks missing; no disabled checkboxes (calmer than greyed controls) | Morning: receipts come from tax invoices, same-type only |
| U6 | Future entries last, unselected | Calm; Owed now unchanged by default | MUT-85 D3 / MUT-392 |
| U7 | No Undo after a lump sum or apply; the quiet toast reports what was issued; correction via reverse/edit | Responsibility: issuing is never undone, so an Undo would promise what it can't keep | Morning: issued documents are corrected by a credit document, not deleted |
| U8 | Phone offline: show, keep the draft, don't queue | Survives interruptions; responsibility (no blind allocation on stale data) | Stripe: unapplied/misapplied payments are hard to see later |
| U9 | Afterwards: one credit line with its split; chips on the entries it paid; one Recent row | Spatial consistency (where it was recorded is where it shows); linked from both sides | Morning "מסמכים מקושרים", Qoyod "عرض" per receipt; avoid Wave's negative bracket on the next invoice |
| U10 | Drawer slides from and back to the inline-end edge; phone sheet from the button; critically damped spring; Reduce Motion = cross-fade; success haptic on the same frame as the toast | Feels physical (apple-design §4, §7, §13, §14) | — |
| U11 | Amount field `dir=ltr`, Plex Mono, 44pt targets, one `role=status` line, rows' outcome joined by `aria-describedby` | Accessible; Arabic first (numbers as people write them) | MUT-85 DR17 |
| U12 | **Recommend C** for Q2: month picker + This year + All + Range | Starts where they are ("send me October" is a month); no invalid state by construction; Levantine months shown, not converted | Morning "תקופה מבוקשת"; Xero/Wave From/To complaints about as-of confusion → we show the opening balance and exact dates in the result row |
| U13 | The drawer owns its period (starts on the card's); MUT-9 D2 "no inputs" is reversed by MUT-803 | Agency, flexibility | Zoho/Wave pick the range in the send dialog |

**Alternatives not recommended (kept for Basel's pick).**
- **B (select on the ledger card):** best for someone who thinks in the card; costs a new mode on a read-only table, hides future entries (not on the card yet), two steps on the phone.
- **C (match moment):** best at the WhatsApp moment; costs new matching logic and lets an excess stay unapplied instead of blocking it (differs from MUT-85 D2). Its capture-time proposal is a good later addition once `payment_recorded` / `payment_applied` show how often transfers split.
- Statement **A** (presets + Last month) is the cheap fallback if C's URL/period change is too much for this release; **B** (From/To) adds typing and the only error state.

## 7. Conflicts and stale items found

1. **MUT-85 DR3 ("honest" note) and DR9 (D8 unapplied notice) are explainer sentences**, written 2026-10-23, before Basel's 2026-11-26 minimal-copy / no-explainer rule. Dropped here; DR9's job is done by U2's source switch.
2. **MUT-85 DR15's button sits on the CurrencyBlock strip**, which MUT-664a moved to the Details tab; the default tab is now the Ledger card. Moved to the page header. **DR10's "Show → Receivables tab"** target no longer exists; the flash moves to the ledger card line.
3. **Phone `OpenOwedPicker` sorts newest first** (`occurredOn` desc); MUT-85's rule is oldest first by due date. The lump sum replaces the picker (Q4), so the phone takes the oldest-first rule.
4. **MUT-9 D2** says the statement drawer has no period input ("the range is the page's Period"); MUT-803 reverses it (U13). Needs a line in ADR-355.
5. **Portal "quarter" is labelled "Last 3 months"** (آخر 3 أشهر), and the phone has no such option; the phone has "Last month", the portal not. Alternative A aligns both on five presets; C replaces both lists.
6. **Alternative C** would let a lump sum leave money unapplied instead of blocking an excess, which contradicts MUT-85 D2 / MUT-6 D1's no-overpayment intent (no credit is created, but money stays loose). Only matters if Basel picks C.
7. **Undo** (resolved 2026-12-02): none after a lump sum or apply (planner decision). **Q3 = C** (Basel 2026-12-02) replaces the earlier recommendation A: one document per entry in the same step, MUT-661's single control in all three alternatives.
