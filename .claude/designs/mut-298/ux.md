# MUT-298 Firm books — UX for the remaining children

Epic MUT-298. Planner: plan-mut-298-mac2. UX architect pass, 2026-12-03.
Scope: MUT-306 invites and members, MUT-307 approval, MUT-312 month close (refinements inside the approved wireframe), MUT-311 staff reimbursements and MUT-313 VAT summary (new: three alternatives, Basel picks), MUT-798 vendor credit (server-first, the UI it implies).

Settled, not reopened: the brief `.claude/designs/firm-books.md` (D1–D15, DR1–DR14, approved 2026-10-19) and `.claude/designs/mut-299-firm-books-wireframe.html`. Built and reused: Bills portal (MUT-309, `.claude/designs/mut-309-portal-bills.md`) and phone bills (MUT-310), roles and hiding (MUT-305, `.claude/designs/mut-305-firm-roles.md` §10).

Wireframes (A/B/C for MUT-311 + MUT-313): `.claude/designs/mut-298/wireframes.html`. The same file is queued for publishing at `~/Work/tools/epic-ops/state/publish-queue/MUT-298-wireframes.html`.

**Waiting on Basel:** the pick A/B/C for where reimbursements and the VAT summary live. Recommended: **A**. MUT-306, MUT-307, MUT-312 and MUT-798 are not blocked by it.

---

## 0. What changed since the approved wireframe (so the refinements fit the real portal)

The portal moved on after 2026-10-19. The refinements use today's names:
- Navigation is the **pill**: Home · Owed · Paid · Spent · Clients (`hosted.destinations`: الرئيسية · المستحق · المدفوع · المصروف · العملاء). DR1's "Firm" item becomes a sixth pill item **Firm / المكتب**, owners and bookkeepers only (a submitter keeps Spent alone, MUT-305 §10.2).
- Spent's tabs are Expenses · Groups · Receipts · Bills (MUT-309 D2). DR1's "To review" is today's Receipts tab.
- Home has a **Waiting for you / بانتظارك** lane (MUT-309 S9). DR3's "Needs attention" rows are groups in that lane, **with no amounts** (Basel's no-totals-on-home rule; MUT-309 already follows it).
- "We owe / علينا" and "Owed to us / لنا" live on the **Owed** page (MUT-309 S8), not on Home. The approved wireframe's frame 6 (big figures on the Overview) is superseded by that, which keeps home free of totals.
- Phone home is **Recent**.
- Digits are Western; months are Levantine (تشرين الثاني); amounts `<bdi>` (MUT-309 §7).

## 1. Information architecture

### 1.1 Objects and names

| Object | en | ar | Notes |
|---|---|---|---|
| Firm (nav) | Firm | المكتب | owners, bookkeepers |
| Member | Member | عضو | |
| Roles | Owner · Bookkeeper · Submitter | مالك · مسؤول الحسابات · مقدّم مصاريف | see decision U1 on "مسؤول الحسابات" |
| Invitation | Invitation · Invited | دعوة · مدعوّ | |
| Approval states | Waiting for approval · Rejected · (approved: no pill) | بانتظار الموافقة · مرفوض | DR7 |
| Month close | Month close · Closed · Reopen | إقفال الشهر · مقفل · إعادة فتح | |
| Paid by | Paid by: The firm / {member} | دفعها: المكتب / {member} | MUT-311 |
| Owed to staff | Owed to staff | للفريق علينا | per member, per currency |
| Mark reimbursed | Repay | سداد | one payment, several expenses |
| Owed to you (submitter) | Owed to you | لك على المكتب | |
| VAT summary | VAT for your accountant | ملخّص الضريبة للمحاسب | never "return", "filing", "compliant" (§14) |
| VAT sides | On sales · On purchases · Difference | على المبيعات · على المشتريات · الفرق | |
| No VAT recorded | No VAT recorded | دون ضريبة مسجّلة | count + drill-down |
| Vendor credit | Credit with {vendor} | رصيد لنا عند {vendor} | MUT-798 |
| Matter | Matter | الملف | unchanged (Basel) |

### 1.2 Where each thing lives

| Thing | Portal | Phone |
|---|---|---|
| Members, invites, role, remove | Firm › Members | — (accept sheet only; switcher "Invited") |
| Require approval (owner) | Firm › Members, one switch row at the top | — |
| Approval queue | Spent › **To approve (n)** tab, approvers only, shown while approval is on or rows wait | pills on Recent; approving stays on the portal (works at 375 px, DR8) |
| Rejected → edit and resubmit | Expense drawer (submitter) | Recent row → expense sheet |
| Month close | Firm › Month close | outbox refusal sentence (DR4) |
| Paid by | Expense drawer, Receipt review | add/edit expense sheet |
| Owed to staff, Repay | **depends on A/B/C** | — |
| Owed to you | **depends on A/B/C** (portal Spent for a submitter) | Recent, filter "Paid by me" |
| VAT summary | **depends on A/B/C** | not on the phone (accountant-facing, wide tables) |
| Vendor credit | Spent › Bills (strip + vendor rows), Bill pay pane | phone bills: the credit line on a vendor's bill |

### 1.3 Entry points
- Invite email → accept page (portal) or the app via universal link → accept sheet (phone).
- Home › Waiting for you: "Expenses to approve", "Bills due", "{Month} not closed", and per the pick, "Staff to repay" (no amounts).
- Owed page: We owe includes staff (a STAFF bill is a bill, §8.4).
- Close blocked → the waiting rows → Review.
- Closed-month refusal (anywhere) → owner: "Reopen {month}".

## 2. Journey (a small Ramallah/Amman law office)

مكتب الخطيب للمحاماة: ريم الخطيب (owner), سامي ناصر (bookkeeper), ليلى حدّاد and عمر عودة (lawyers, submitters). ILS in Ramallah, JOD for the Amman file.

1. **Day 1, Ramallah.** ريم opens Firm › Members, invites ليلى as a submitter. The drawer says "Invitation sent". ليلى taps the email on her phone, the app opens the "Join مكتب الخطيب للمحاماة?" sheet, she joins and lands on Recent with Spent only.
2. **Any weekday.** ليلى pays the court fee at صلح رام الله (₪150) in cash, photographs the receipt in the app. "Paid by" already says **Me** (her last choice; owners default to The firm). The entry sits "Waiting for approval" on Recent. Offline in the court basement, it waits in the outbox and sends when she's back up.
3. **Same evening.** سامي sees "Expenses to approve · 3" on Home, approves on the portal. ليلى's row loses its pill. Because she paid, a staff bill for ₪150 now exists.
4. **One rejected.** سامي rejects a ₪48 stationery receipt: "الإيصال غير واضح". ليلى sees the reason on the row, retakes the photo, saves; it is waiting again (DR9).
5. **Payday (1st of the month).** سامي repays ليلى ₪305 for three expenses in one bank transfer and عمر JOD 33.500 in cash (separate payment per currency). ليلى sees the three rows marked "Repaid".
6. **Start of the next month.** Home shows "تشرين الثاني not closed". سامي opens Firm › Month close. Two expenses still wait → he approves them from the list, closes November. Later ريم reopens it with a reason to fix a date; سامي's open drawer meanwhile is refused inline: "تشرين الثاني 2026 مقفل…".
7. **Every two months (their VAT period).** The accountant, أبو خالد, asks for the figures. سامي opens the VAT summary, which already shows Sep–Oct 2026 (the profile's VAT period, nothing to set), per currency: on sales, on purchases, difference; "9 with no VAT recorded" → he fixes three, the rest are VAT-free (rent, court fees). He downloads the accountant pack (MUT-314).
8. **Hundredth time.** The staff and VAT figures are where he already works; nothing to configure; approvals are a 2-minute pass on Home's lane.

## 3. Flows and edge states

Roles: **O** owner, **B** bookkeeper, **S** submitter. "Refused" always inline in the drawer or row, never toast-only (DR4).

### 3.1 MUT-306 Invites and members (refines frame 3)

**Members tab (Firm › Members).** Rows: name (or email while invited), role pill, action.
- Remove the approved wireframe's sub-lines that explain roles ("يوافق على المصاريف ويقفل الأشهر") and "last owner, can't change": minimal copy. The last owner's Manage opens with role and Remove disabled and one reason line "Last owner" / "آخر مالك".
- Invited row: email, "Invited · expires {date}" / "مدعوّ · تنتهي {date}", actions Resend · Revoke (Revoke is an `InPlaceConfirm` row).
- Top: the owner's switch row **Approve submitters' expenses / الموافقة على مصاريف مقدّمي المصاريف** (MUT-307 `requireApproval`). B sees it read-only, S never reaches Firm.
- Seat count beside the Invite button: "4 of 5" / "4 من 5" (plan limits are data, Basel 2026-11-26). Counts members and pending invites (see U3).

**Invite drawer.** Email · Role (segmented: Submitter (default) · Bookkeeper · Owner; Owner only offered to an owner) · Send invitation.
- Success, always: "Invitation sent to {email}" + expires date. Same answer whether the email has an account (D3).
- Already a member of this firm: under Email "Already a member". (The owner already sees the member list, so this leaks nothing.)
- Already invited: the drawer turns the primary into **Resend**.
- **PLAN_LIMIT (5 staff per Firm subscription):** the drawer doesn't open the form; it shows the existing `PlanLimitNotice` shape: title "Firm includes 5 members" / "يشمل برنامج المؤسسة 5 أعضاء", line "Limit reached: 5 of 5" / "بلغت الحد: 5 من 5", and an action "Revoke an invite" when one is pending (no upgrade button: Firm is the top plan). The same notice answers a 409 `PLAN_LIMIT` from a race (two owners inviting at once).
- `RATE_LIMITED`: "Too many invitations. Try again in {n} minutes." (existing rateLimited plural shape).
- Offline/unreachable: the existing `Unreachable` banner, form kept.

**Manage member drawer.** Role (segmented) · Remove from firm.
- Role change saves on select, quiet "Saved" flash; Undo for 5 s instead of a confirm (principle 3).
- B opens it read-only (members read).
- Granting Owner: only O. Demoting the last owner: disabled, "Last owner".
- Remove: `InPlaceConfirm` "Remove {name}?" → row leaves; their records stay attributed. Removing yourself = **Leave firm** (not offered to the last owner).
- A removed member who is still owed money (MUT-311) keeps their staff rows, labelled "{name} · left" / "{name} · غادر".

**Accept step.**
- Portal: after sign-in, full page before the app: "Join {firm}?" / "الانضمام إلى {firm}؟", line "As {role} · invited by {name}", buttons **Join** / **Not now**. Not now keeps the invite until it expires; the switcher shows the firm with an "Invited" pill, which reopens this page.
- New email: the link sets a password first (SETUP via INVITE token), then this page.
- Signed in as another email: "This invitation is for l•••@gmail.com." + Sign out and continue.
- Expired / used / revoked (410 `SETUP_LINK_UNUSABLE` `state`): "This invitation has expired. Ask {name} for a new one." / "…was already used." / "…was withdrawn."
- Phone: the same content as a sheet over Recent; Join switches profile and closes the sheet; the switcher row shows "Invited".
- Join while the firm is at its seat limit (race): "{firm} is full. Ask {name}." / "اكتمل عدد أعضاء {firm}. راسل {name}."

### 3.2 MUT-307 Approval (refines frame 4)

- `initialApprovalFor`: S on a firm with approval on → Waiting. O/B → approved, no pill.
- **Spent › To approve (n)** (O, B): rows as frame 4: what · who · date · amount · Approve / Reject. Focus moves to the next Approve; live region "Approved. 1 left." Reject → reason field in the row (required), Save rejection. No bulk (DR11). Empty: "Nothing to approve" / "لا شيء بانتظار الموافقة" and the tab hides when approval is off and nothing waits.
- A row dated in a closed month: buttons disabled, line "{month} is closed" (O6); O also gets "Reopen {month}".
- `VERSION_MISMATCH` (S edited it meanwhile): the row refreshes, "Showing the latest" sentence.
- **Submitter, portal:** Spent › Expenses shows their rows with pills. Rejected row → drawer opens with a rose banner "Rejected: {reason}" / "مرفوض: {reason}", fields editable, primary **Resubmit** / **إعادة الإرسال**; Delete in the footer.
- **Phone, Recent:** pill on each own row: butter "Waiting for approval", rose "Rejected". Tap a rejected row → sheet with the reason line on top, fields editable, **Resubmit**. Offline: Resubmit queues; the row shows "Waiting to send" until the outbox clears; then it is "Waiting for approval".
- Totals (Recent's summary card, Spent strip) count approved only (§5.2), so a submitter's own card can be lower than their list; no explanation line (minimal copy). Rows always show their state.
- Approval turned off with rows waiting: they stay waiting (§5.3), the tab stays until they're decided.
- Home lane (O, B): "Expenses to approve · 3" / "مصاريف بانتظار الموافقة · 3", no amounts.

### 3.3 MUT-312 Month close (refines frame 5)

**Firm › Month close.** One list of months, newest first.
- The next month to close (the month after `closedThroughMonth`, only once it has ended): row "{Month}" + **Close {month}**.
  - First close ever: the row offers last month; a month select lets the owner start earlier, once.
  - Blocked (DR10): the row shows "{n} waiting for approval" with the rows listed under it, each with Review (opens the approval row in place). Close stays disabled until 0.
  - Click Close → `InPlaceConfirm` "Close {month}?" → row becomes lavender **Closed** pill; a quiet "{Month} closed" flash.
- Closed months: lavender pill "Closed", closed by / date as a sub-line only on hover/expand (not needed to act).
- The latest closed month, owner only: **Reopen** → in-place reason field (required) → **Reopen {month}**. B sees no Reopen.
- Home lane: "{Month} not closed" from the 5th of the next month (calm: not on the 1st).
- **Refusal anywhere** (expense, bill, payment, reversal, approve, receipt filing): banner in the open drawer: "{Month YYYY} is closed. Ask an owner to reopen it." O: "{Month YYYY} is closed. Reopen {month}". The form keeps every field (survives interruptions).
- **Phone outbox:** the entry stays in the outbox, editable, with the same sentence; actions **Change date** / **Delete**. No reopen on the phone (owner reopens on the portal; reason entry and audit live there).
- Race: close while someone saves → the save waits (row lock) then gets the refusal above.

### 3.4 MUT-311 Staff reimbursements (new; placement = A/B/C)

Common to all three:
- **Paid by** on the expense drawer, Receipt review and the phone sheet: a two-option control **The firm · {Me | member}**; O/B can pick any member from a select; S picks The firm or Me. Default: the person's last choice on this profile (nothing to set up); first time: O/B → The firm, S → Me.
- A **Waiting** expense paid by a member is not owed yet: no "Owed" anywhere until approved (§8.4).
- Approved + paid by a member → a STAFF bill for that member exists (server). The expense row shows a neutral line "Paid by {name}".
- **Repay** (O, B): pick member → their unpaid expenses, all checked, oldest first, one currency at a time (a currency switch when they're owed in two) → Amount (defaults to the checked sum, editable lower: allocates oldest first; "Left after this") · Date (today) · Cash / Bank transfer · Repay. One payment covers several expenses.
  - Saved: rows leave Owed to staff (or show what's left), quiet flash "Repaid {name} · {amount}".
  - Closed month date: DR4 banner in the pane.
  - Reverse a repayment: the bill payment's Reverse (MUT-309 S6, reason required); the expenses are owed again.
- Changing Paid by on an approved expense: unpaid → the staff bill follows; already repaid → refused under the field "Repaid already. Reverse the repayment first." / "سُدِّد. اعكس السداد أولًا."
- Submitter "Owed to you": their expenses paid by them, approved and not repaid, per currency, then "Repaid {date}" rows. Pills: none while owed (quiet), mint "Repaid / سُدِّد" after.
- Empty: "No one is owed" / "لا مستحقات للفريق". Submitter: "Nothing owed to you" / "لا شيء لك على المكتب".
- Error: `Unreachable` banner with Retry; phone offline: Owed to you shows the last-known list with "Updated {time}".
- A removed member keeps their owed rows ("· left").

| Alt | Owed to staff lives | Submitter "Owed to you" (portal) | Phone |
|---|---|---|---|
| A inline | Spent › Bills, a **Vendors · Staff** switch; Owed page's We owe includes staff | a line on top of their Spent › Expenses | Recent filter "Paid by me" with the owed line |
| B dedicated | Firm › **Staff** tab | Spent › a "Owed to you" tab | a row in the profile menu → Owed to you |
| C proactive | Home lane "Staff to repay" + Month close checklist step; details in a drawer | the same line as A | a quiet "Repaid" pill only, plus the filter |

### 3.5 MUT-313 VAT summary (new; placement = A/B/C)

Common:
- Period defaults to the profile's **VAT period setting** (`hosted.vat.period`: monthly / every 2 months / yearly; none → monthly), last complete period first. Previous / next period arrows; no free date range in v1.
- **Per currency, never summed:** ILS and JOD side by side on desktop, stacked at 375 px. Each: On sales · On purchases · Difference, then "{n} with no VAT recorded".
- Basis: invoice (D9). On purchases = bills by issue date + approved expenses without a bill payment. Waiting expenses aren't counted: a row "{n} waiting for approval" links to To approve.
- State pill per period: lavender "Closed" when every month in it is closed; otherwise "May still change" / "قد يتغيّر" (D11 wording, never "final").
- **Drill-down:** each figure opens its rows (date · who/vendor · الملف when set · net · VAT), sortable, with the existing expense/bill drawer on click. "No VAT recorded" opens those rows; fixing one (VAT row, DR14) updates the counts in place.
- Title "VAT for your accountant" / "ملخّص الضريبة للمحاسب". Copy guard words never appear (no return/filing/compliant/إقرار/معتمد).
- Empty period: "No VAT in this period" / "لا ضريبة في هذه الفترة" (counts still shown).
- Error: `Unreachable`; a currency with only unrecorded rows shows the count alone.
- S: never (summaries none). B and O: read.
- Phone: none.

| Alt | VAT summary lives |
|---|---|
| A inline | Owed page, a third strip **VAT** beside Owed to us and We owe, one currency switch for all; "Rows ›" opens a drawer |
| B dedicated | Firm › **VAT** tab, a full page using the width (currencies as columns) |
| C proactive | Home lane "VAT for Sep–Oct ready" when a VAT period ends (no amount) + Month close checklist; opens a drawer |

### 3.6 MUT-798 Vendor credit (server-first)

- **Where it comes from:** a bill payment larger than what's left, or a payment to a vendor with no bill yet ("Pay in advance"). The server keeps the unallocated part as credit per **vendor and currency** (replaces B308-4's "fully allocated" refusal; the posting rule: a credit is not spend until it lands on a bill).
- **Bills tab strip:** a fourth figure "Our credit" / "رصيد لنا" per currency next to We owe and Overdue, shown only when non-zero. **We owe is not reduced by credit** (gross, honest); the credit shows beside it.
- **Vendor's bills:** a line on top of a vendor-filtered list and in each open bill of that vendor: "Credit with {vendor}: ₪200.00" / "رصيد لنا عند {vendor}: ₪200.00".
- **Pay pane:** when the vendor has credit in **the bill's currency**, a switch "Use credit ₪200.00" (on by default), Amount reduces, "Left after this" updates. Credit in another currency is never offered (a JOD credit never touches an ILS bill).
- Overpaying in the pay pane: instead of the MUT-309 error, the line under Amount reads "₪200.00 becomes credit with {vendor}" and saving keeps it.
- Reversal of a payment whose credit was used: refused "Its credit was used on {bill}. Reverse that first."
- Phone bills (MUT-310): the credit line on the bill screen only; using credit is portal-first.
- Owed page: no change beyond the strip (credit is not "owed to us" by a client).

## 4. State inventory

| Screen | States |
|---|---|
| Firm › Members | loading (skeleton rows) · members only · with invites · at seat limit (count "5 of 5", Invite opens the limit notice) · B read-only · unreachable |
| Invite drawer | form · sending · sent · already a member · already invited (Resend) · plan limit · rate limited · unreachable |
| Manage member | editable · read-only (B) · last owner · confirm remove · saved + undo · role refusal |
| Accept page / sheet | invite · new account (password first) · wrong email · expired · used · revoked · firm full · joined |
| Switcher | firm row with "Invited" |
| To approve tab | rows · after action (focus, live region) · rejecting (reason) · closed-month row · version refreshed · empty (tab hides when off) |
| Expense drawer (S) | waiting · rejected (banner + Resubmit) · approved (read-only for S, D6 "own" rule) · closed month |
| Recent (phone) | pills · waiting to send · rejected sheet · offline banner |
| Month close | next month closable · blocked by n waiting · confirming · closed flash · reopen (O) with reason · B no reopen · first close (month select) · nothing to close yet |
| Phone outbox | closed-month refusal (Change date / Delete) · role refusal |
| Owed to staff (alt) | members owed · one member in two currencies · repay pane · saved · partly repaid · closed month · member left · empty · unreachable |
| Owed to you | owed · repaid rows · nothing owed · offline (last known) |
| VAT summary (alt) | two currencies · one currency · may still change · closed · rows drill-down · no VAT recorded rows · waiting not counted · empty period · unreachable |
| Bills with credit | strip with Our credit · vendor credit line · pay pane with Use credit · overpay becomes credit · reversal refused |

## 5. Copy deck (ar / en)

Plurals through `useTp` / ARB plurals. `{month}` Levantine. Keys under `hosted.firm.*`, `hosted.members.*`, `hosted.approval.*`, `hosted.close.*`, `hosted.staff.*`, `hosted.vatSummary.*`, `hosted.bills.credit.*`.

| Key idea | en | ar |
|---|---|---|
| Nav | Firm | المكتب |
| Tabs | Members · Month close · Accountant pack (+ B: Staff · VAT) | الأعضاء · إقفال الشهر · حزمة المحاسب (+ B: الفريق · الضريبة) |
| Roles | Owner · Bookkeeper · Submitter | مالك · مسؤول الحسابات · مقدّم مصاريف |
| Invite | Invite · Email · Role · Send invitation | دعوة · البريد الإلكتروني · الدور · أرسل الدعوة |
| Sent | Invitation sent to {email} | أُرسلت الدعوة إلى {email} |
| Invited row | Invited · expires {date} | مدعوّ · تنتهي {date} |
| Row actions | Resend · Revoke · Manage | إعادة الإرسال · سحب الدعوة · إدارة |
| Seats | {n} of {max} | {n} من {max} |
| Plan limit | Firm includes {max} members · Limit reached: {n} of {max} · Revoke an invite | يشمل برنامج المؤسسة {max} أعضاء · بلغت الحد: {n} من {max} · اسحب دعوة |
| Already member | Already a member | عضو بالفعل |
| Rate limited | Too many invitations. Try again in {n} minutes. | دعوات كثيرة. حاول بعد {n} دقيقة. |
| Last owner | Last owner | آخر مالك |
| Remove | Remove {name}? · Remove · Leave firm | إزالة {name}؟ · إزالة · مغادرة المكتب |
| Left member | {name} · left | {name} · غادر |
| Approval switch | Approve submitters' expenses | الموافقة على مصاريف مقدّمي المصاريف |
| Accept | Join {firm}? · As {role} · invited by {name} · Join · Not now | الانضمام إلى {firm}؟ · بصفة {role} · دعاك {name} · انضمام · ليس الآن |
| Wrong email | This invitation is for {masked}. · Sign out and continue | هذه الدعوة لـ {masked}. · اخرج وتابع |
| Unusable | This invitation has expired. Ask {name} for a new one. · was already used. · was withdrawn. | انتهت صلاحية هذه الدعوة. اطلب من {name} دعوة جديدة. · استُخدمت هذه الدعوة. · سُحبت هذه الدعوة. |
| Firm full | {firm} is full. Ask {name}. | اكتمل عدد أعضاء {firm}. راسل {name}. |
| Approval tab | To approve | للموافقة |
| Pills | Waiting for approval · Rejected | بانتظار الموافقة · مرفوض |
| Actions | Approve · Reject · Reason · Save rejection | موافقة · رفض · السبب · احفظ الرفض |
| Live | Approved. {n} left. · Rejected. {n} left. | تمت الموافقة. بقي {n}. · رُفض. بقي {n}. |
| Empty | Nothing to approve | لا شيء بانتظار الموافقة |
| Rejected banner | Rejected: {reason} | مرفوض: {reason} |
| Resubmit | Resubmit | إعادة الإرسال |
| Home lane | Expenses to approve · {Month} not closed · Staff to repay (C) · VAT for {period} ready (C) | مصاريف بانتظار الموافقة · لم يُقفل {month} · سداد للفريق · ملخّص الضريبة لـ{period} جاهز |
| Close | Close {month} · Close {month}? · Closed · {Month} closed | إقفال {month} · إقفال {month}؟ · مقفل · أُقفل {month} |
| Blocked | {n} waiting for approval · Review | {n} بانتظار الموافقة · مراجعة |
| Reopen | Reopen · Reason · Reopen {month} | إعادة فتح · السبب · إعادة فتح {month} |
| Refusal | {Month YYYY} is closed. Ask an owner to reopen it. · Reopen {month} | {month} مقفل. اطلب من المالك إعادة فتحه. · إعادة فتح {month} |
| Outbox | Change date · Delete | غيّر التاريخ · حذف |
| Paid by | Paid by · The firm · Me | دفعها · المكتب · أنا |
| Row line | Paid by {name} | دفعها {name} |
| Owed to staff | Owed to staff · Vendors · Staff | للفريق علينا · الموردون · الفريق |
| Repay | Repay · Repay {name} · Amount · Date · Cash · Bank transfer · Left after this | سداد · سداد لـ{name} · المبلغ · التاريخ · نقدًا · تحويل بنكي · المتبقي بعد هذا |
| Repaid | Repaid {name} · {amount} · Repaid {date} · Repaid | سُدِّد لـ{name} · {amount} · سُدِّد {date} · سُدِّد |
| Paid-by refusal | Repaid already. Reverse the repayment first. | سُدِّد. اعكس السداد أولًا. |
| Owed to you | Owed to you · Paid by me | لك على المكتب · دفعتها أنا |
| Empty | No one is owed · Nothing owed to you | لا مستحقات للفريق · لا شيء لك على المكتب |
| VAT title | VAT for your accountant | ملخّص الضريبة للمحاسب |
| VAT figures | On sales · On purchases · Difference | على المبيعات · على المشتريات · الفرق |
| VAT counts | {n} with no VAT recorded · {n} waiting for approval | {n} دون ضريبة مسجّلة · {n} بانتظار الموافقة |
| VAT state | Closed · May still change | مقفل · قد يتغيّر |
| VAT empty | No VAT in this period | لا ضريبة في هذه الفترة |
| Rows | Rows · Net · VAT · Matter | القيود · الصافي · الضريبة · الملف |
| Credit | Our credit · Credit with {vendor}: {amount} · Use credit {amount} · {amount} becomes credit with {vendor} · Pay in advance | رصيد لنا · رصيد لنا عند {vendor}: {amount} · استخدم الرصيد {amount} · يصبح {amount} رصيدًا لنا عند {vendor} · دفعة مقدّمة |
| Credit refusal | Its credit was used on {bill}. Reverse that first. | استُخدم رصيدها في {bill}. اعكس ذلك أولًا. |
| Offline (phone) | Waiting to send · Updated {time} | بانتظار الإرسال · حُدّث {time} |

## 6. Decisions (each with its principle)

| # | Decision | Principle / precedent |
|---|---|---|
| U1 | **Bookkeeper = "مسؤول الحسابات"**, not "محاسب". The external accountant is already "المحاسب" (accountant desk, accountant pack, and now "ملخّص الضريبة للمحاسب"); two people with one word breaks the VAT page and pack copy. Existing `hosted.members.role.BOOKKEEPER` (Malafat roles) stays as it is. **Copy that changes UX: planner, put this in Basel's inbox as a small decision if you agree.** | 7 Arabic first, 8 labels people use |
| U2 | Paid by defaults to the person's last choice (first time: owner/bookkeeper → firm, submitter → me). | 2 nothing to set up (Expensify's "reimbursable" default per user) |
| U3 | Seat limit = 5 staff (BOOKKEEPER + SUBMITTER members **and pending invites**); owners/co-owners don't count (Basel 2026-11-22: "owner + 5 staff"; co-owners have their own `partners` limit). Planner's reading of Basel's decision, not a new question. | data rule |
| U4 | Role change saves on select with Undo, not a confirm. Remove keeps an in-place confirm (it ends sessions). | 3 undo over "are you sure" |
| U5 | Approving stays on the portal (works at 375 px web, DR8); the phone shows pills and handles resubmit. | 3 fewest decisions; the phone's job is capture |
| U6 | "{Month} not closed" on Home from the 5th, not the 1st. | 5 calm |
| U7 | VAT period from the profile's existing VAT period setting. | 2 nothing to set up |
| U8 | Vendor credit is shown beside We owe, never netted into it, never across currencies. | honesty (D11 spirit), brief §8.3 |
| U9 | The approved wireframe's role-explaining sub-lines and the Overview big figures are dropped (superseded by minimal copy and MUT-309 S8). | 8 says only what's needed; no totals on home |
| U10 | Repay is one currency per payment; the pane switches currency. | brief §8.3 never summed across currencies |

## 7. A/B/C (the pick Basel makes)

Full detail and clickable flows in the wireframe page.

- **A · Where the money already is.** Staff are a "Staff" side of Spent › Bills (a STAFF bill is a bill); VAT is a third strip on the Owed page beside Owed to us and We owe. *Best at:* nothing new to find; one Pay pane for vendors and staff; cheapest build (MUT-309 parts). *Costs:* the Owed page grows; VAT is a strip, so the drill-down is a drawer, narrower than a page. *Learns from:* Xero (bills and expense claims in one Bills to pay list), Wave (sales tax beside the money).
- **B · A place for each.** Firm › Staff and Firm › VAT tabs next to Members, Month close, Accountant pack. *Best at:* the clearest map; the VAT page uses the full width (currencies as columns, rows inline). *Costs:* two more tabs to learn; staff debts sit apart from We owe; a bookkeeper pays vendors in one place and staff in another. *Learns from:* Expensify / Zoho Expense (Reimbursements tab), QuickBooks (Reports › VAT/GST).
- **C · It comes to you.** No new place: Home's lane says "Staff to repay" and "VAT for Sep–Oct ready" (no amounts) and the Month close tab becomes a short checklist that holds both; each opens a drawer. *Best at:* calm, starts at the moment of need (payday, period end). *Costs:* nowhere to look things up mid-month except Home; a firm that doesn't close months rarely meets the checklist; most build (lane timing rules). *Learns from:* Pilot / Bench month-end close checklists, Ramp "Needs attention".

**Recommendation: A.** Principle 1 *starts where they already are* and 3 *fewest decisions*: the bookkeeper already pays vendor bills in Spent › Bills, and the model already makes a staff debt a bill, so Repay is the same pane with a different payee; the VAT figure lands on the page that already answers "what is owed between us and the world, per currency". It adds no nav item and reuses the MUT-309 strip, switch and drawer. C's two lane rows can be added to A later at low cost if Basel wants the nudge.

## 8. Claude Design

No new visual assets. All surfaces reuse existing components, pills (DR7 brand pairs) and existing icons; there are no illustrations or motion beyond the existing drawer and flash. No `claude-design-brief.md` is written. The wireframe's only placeholder is the existing empty-state slot, labelled "reuse existing empty-state art (no new brief)".

## 9. Rule checks

- Arabic first, RTL designed: yes, ar is the default in the wireframe; English is a toggle.
- No money totals on home: Home rows carry counts and names only, in every alternative.
- Minimal copy: no explainer lines; the two exceptions carry a needed fact: "May still change" (D11) and the closed-month sentence (DR4).
- Matter stays الملف.
- No icons, illustrations or motion drawn.
- Flagged against a Basel rule: the approved wireframe frame 6 showed big totals on the Overview; MUT-309 S8 already moved them to Owed, and this pass follows S8. Also the approved frame 3 sub-lines explained roles; dropped (U9).
