# MUT-864 UX: held allocation numbers in Issue all

Epic MUT-566 (allocation numbers only). Ticket MUT-864 (tech debt, from TD-321): "Let Issue all offer the held-allocation-number choices inline". Status: **DRAFT, waiting for Basel's pick** (A / B / C in `mut-864-wireframes.html`). Author: epic-ops ux-architect, 2026-12-14.

## 0. What changed since the ticket was written

The ticket asks for "the four choices" inline: issue without a number, cancel, ask for a review, ask for help. ADR-560 and ADR-561 (MUT-1952 part 2, 2026-12-14) replaced that:

- The **owner** may cancel a held issue, ask the accountant (through the conversation), or enter an allocation number by hand (MUT-711).
- The profile's **accountant** decides CONTINUE / CANCEL / FURTHER_OBJECTION on the desk (`ClientHolds.tsx`). CONTINUE only approves; the hold becomes `CONTINUE_APPROVED`.
- After an approval, the **owner's one tap** issues the document without a number (re-send with `withoutAllocation.heldKey`).
- With **no accountant** on the profile, the owner gets cancel and the manual number. The drawer also offers Ask for help, which goes to MTB3A support when support is on (`helpTargets`, help kind `accountant` falls back to support).

So the inline choices must be **exactly what the issue drawer offers today** (`IssueDocumentDrawer.tsx` 591-643, 816-850):

| Hold status (owner reads `GET /v1/issuing/allocation-holds`) | Accountant on the profile | Owner's actions, in this order |
|---|---|---|
| `HELD` or `REVIEW_REQUESTED` | yes | Ask the accountant · Enter a number by hand · Cancel the invoice |
| `HELD` or `REVIEW_REQUESTED` | no | Enter a number by hand · Cancel the invoice · Ask for help (support; only where support is on) |
| `CONTINUE_APPROVED` (decided by the accountant) | yes (by definition) | Issue without a number (confirm) · Cancel the invoice |
| `CANCELLED`, `ISSUED` | | none: the hold is closed. A cancelled item is an ordinary To issue row again; an issued one leaves the list. |

## 1. What the code does today (findings)

1. **The toast's copy is wrong now.** `hosted.documentsDue.heldN` says "issue it on its own to choose". The owner can't choose any more, and nothing in the drawer is a choice they'd go there for unless they type a number by hand.
2. **The batch answer carries no `heldKey`.** `POST /v1/documents-due/issue` (`documents-due.ts` 213-236) catches the 409, keeps only `reason`, and drops `details.heldKey` (= `itemKey(batchKey, entryId, shareOf)`). The portal can't cancel or re-send that item from the list.
3. **A hold doesn't know its entry.** `allocation_holds` keeps type, date, total, currency and the customer's name (ADR-560 d2), but not the Owed or Received it was for. After a reload the To issue list can't tell which row is held. The drawer's `approvedHoldFor` falls back to matching type + date + currency + total. A batch issue is dated the batch day, and the drawer opens on today, so **an approval the accountant gives on a later day is never found**. The owner taps Issue, sends a fresh request, and gets a second hold.
4. **A second Issue all asks again.** Held items stay `issuable` in To issue and count in "Issue all · N". Pressing it again sends a new request (new key) for each, so each one gets a new hold at the Tax Authority and a new row on the accountant's desk.
5. **A manual number leaves the hold open.** An issue with `manualAllocation` doesn't close the matching hold. The accountant's desk keeps showing an invoice that was already issued, and the Tax Authority's held request stays open.
6. **The accountant's desk has no Issue all.** Owners issue. The desk lists a client's holds and decides (`ClientHolds.tsx`). Nothing changes there, except that S2 lets it name the entry.
7. **The phone has no Issue all.** `to_issue_screen.dart` issues one row at a time through the wizard, and the wizard already handles a held refusal (`errors.dart` `heldKey`). So the wireframes show the portal only (see section 8).

## 2. Information architecture

| Object | ar | en | he | Where |
|---|---|---|---|---|
| Held item (an item of To issue whose issue the Tax Authority held) | معلّقة (block/chip title) | Held | עצורים | To issue, inside its client group |
| Waiting for the accountant (status of a HELD hold, accountant present) | بانتظار قرار المحاسب | Waiting for your accountant | ממתין להחלטת רואה החשבון | A only (B hides the default) |
| Approved (CONTINUE_APPROVED) | تمت الموافقة | Approved | אושר | row status word |
| Review requested (REVIEW_REQUESTED) | طُلبت مراجعة | Review requested | נתבקשה בחינה מחדש | row status word |

Entry points: (1) Issue all's result, at the moment it happens; (2) the To issue list on any later visit (the hold is read back, S3); (3) the accountant's conversation line (ADR-561), which opens To issue; (4) the issue drawer, unchanged, for a row opened on its own.

## 3. Flows

The recommended alternative (B) is described. A and C differ only where noted.

**F1. Issue all, nothing held.** Confirm in place ("Issue 3 documents for شركة الندى للتصميم? Issuing is final.") → toast `issuedN`. Same as today.

**F2. Issue all, one held.** Confirm → the issued rows fold away. The held row moves into a **"Held · 1"** block at the top of that client's group (motion placeholder D1). Toast: "2 documents issued for … 1 held by the Tax Authority." (new `heldN`). Accountant present: the block head offers **Ask the accountant**. The row is bare: type, entry, date, amount, and ⋯ (Enter a number by hand, Cancel the invoice).
- A: the row stays in place with "Waiting for your accountant" under it; its Issue button becomes **Ask the accountant**; ⋯ holds the rest.
- C: a side drawer opens on its own, "Held · 1 of 1", with the item and its actions as full buttons.

**F3. Issue all, many held.** As F2, with "Held · N". One **Ask the accountant** sends one message for all the held items of this client (the draft lists each: type, client, amount). With A, each row carries its own Ask, so three held items mean three messages. With C the drawer walks them one by one with Next.

**F4. Held and refused in one run.** Toast: "1 document issued … 1 held by the Tax Authority. 1 couldn't be issued." The refused row stays an ordinary row with its refusal line (`refusals.ALLOCATION_REFUSED`) and Issue, which opens the drawer as today. Only held items go into the block. A refusal has its own drawer actions (Check the client, Enter a number by hand) and is not part of this ticket.

**F5. No accountant on the profile.** No block-level Ask. ⋯ holds Enter a number by hand, Cancel the invoice, and Ask for help (support), the drawer's set. A shows "Held by the Tax Authority" under the row, and its visible action is Enter a number by hand.

**F6. The accountant approves later (ADR-561).** The owner gets the accountant's conversation line and push. In To issue, the item's row shows **Approved** and an **Issue without a number** button. Tap → confirm in place ("Issue without a number?") → the document is issued (S5) → toast `issuedOne` ("Tax invoice 1088 issued.") → the row leaves. The rest of the block stays. When the last held item goes, the block goes too. The list picks up the approval by polling while any item is held (the same 30 s as `HOLDS_POLL_MS`) and on window focus.

**F7. Review requested.** The row shows **Review requested**. The owner's actions are unchanged (the accountant may still CONTINUE or CANCEL).

**F8. Cancel the invoice.** ⋯ → Cancel the invoice → confirm in place ("Cancel the invoice?" [Cancel] [Cancel the invoice]) → `POST /v1/issuing/allocation-decisions` CANCEL → toast "Invoice cancelled." → the item leaves the block and is an ordinary To issue row again (nothing was issued; it can be issued later as a new request). **Confirm, not undo**: the Tax Authority hears CANCEL at once, so there is nothing to take back. This is the drawer's existing pattern (`confirm: true` on `cancel_invoice`).

**F9. Enter a number by hand.** ⋯ → Enter a number by hand → the issue drawer opens on that item, already in manual mode (the `ManualAllocationPanel`: the details with Copy, the link to the Tax Authority's page, the 9-digit field), with focus on the field. Issue → the document is issued with the number. The hold is closed (S6) and the row leaves. Drawer-first: typing a number is an edit, so it happens in the drawer, not in the row.

**F10. Ask the accountant.** Opens the issue drawer's help pane (`IssueHelpPane`), To: the accountant, prefilled with the item(s), with code ALLOCATION_HELD and the hold's reference. Send → "Sent." → back to the list. Nothing on the row changes. The accountant already sees the hold on the desk, so the ask only makes it urgent (ADR-560 d6). No "asked" status, because nothing the owner does next depends on it.

**F11. Reload, or come back tomorrow.** The toast is gone. The block (B), the row status (A) or the chip (C) is still there, because each To issue item carries its open hold (S3). "Issue all · N" counts only the items without a hold (S4), so a second Issue all never asks again for a held item.

**F12. Errors.** Cancel or Issue without a number fails: an error toast with the existing wording (`hosted.documentsDue.issueFailed` for issue, `markFailed`-style "That didn't save…" for cancel), and the row stays as it was. Two-step sign-in missing: the existing two-factor toast with Set up (`hosted.twoFactor.issuing.*`), as Issue all does today. Offline: the actions are disabled the way the list's other writes are. Plan limit while issuing without a number: the existing plan-limit toast.

**F13. Another device or another session.** The accountant decides on the desk and the owner's open list updates on the next poll. If the owner cancels in one tab and taps Issue without a number in another, the server answers 409 `ALLOCATION_HOLD_STATE` or `ACCOUNTANT_APPROVAL_REQUIRED`. The list refetches, and the row shows what is true now.

## 4. State inventory (To issue, one client group)

| State | B (recommended) shows | A shows | C shows |
|---|---|---|---|
| No held items | today's group | same | same |
| Issue all confirm | in-place confirm (unchanged) | same | same |
| Just issued, some held | toast + "Held · N" block at top | toast + status line on each held row | toast + stepper drawer opens |
| Held, waiting (accountant) | block row, no word; block head: Ask the accountant | row: pending + "Waiting for your accountant"; button Ask the accountant; ⋯ | row: pending icon; chip "Held · N" on the head |
| Held, no accountant | block row, ⋯ (manual, cancel, ask for help) | row: "Held by the Tax Authority"; button Enter a number by hand; ⋯ | same chip; the stepper lists the three |
| Review requested | row word "Review requested" | row line "Review requested" | stepper line |
| Approved | row word "Approved" + Issue without a number | row line "Approved" + Issue without a number (primary) | row: success icon; stepper primary Issue without a number |
| Confirming cancel / issue without | in-place confirm under the row | same | in the stepper, in place of the buttons |
| Sending (cancel, issue) | the button busy, the row stays | same | same |
| Failed | error toast, the row unchanged | same | same |
| After reload | block from S3 | lines from S3 | chip from S3 |
| Last held item resolved | the block folds away | | the chip goes; the drawer closes |

## 5. Copy deck (ar / en / he)

Existing keys are reused wherever the sentence already fits. **NEW** strings go through `arabic-copy-pass` and `/slopmonster` before building, and to the Review Desk for Basel.

| Use | Key | ar | en | he |
|---|---|---|---|---|
| Toast, held count (**rewrite**, the current text is obsolete) | `hosted.documentsDue.heldN` | one: علّقت سلطة الضرائب مستندًا واحدًا. · two: علّقت سلطة الضرائب مستندين. · few: علّقت سلطة الضرائب {count} مستندات. · many: علّقت سلطة الضرائب {count} مستندًا. · other: علّقت سلطة الضرائب {count} مستند. | {count} held by the Tax Authority. | one: רשות המסים עצרה מסמך אחד. · other: רשות המסים עצרה {count} מסמכים. |
| Block title / chip, with " · {count}" | **NEW** `hosted.documentsDue.held.title` | معلّقة | Held | עצורים |
| Waiting status (A only) | **NEW** `hosted.documentsDue.held.waiting` | بانتظار قرار المحاسب | Waiting for your accountant | ממתין להחלטת רואה החשבון |
| Held, no accountant (A only) | **NEW** `hosted.documentsDue.held.byAuthority` | علّقته سلطة الضرائب | Held by the Tax Authority | נעצר ברשות המסים |
| Toast after cancel | **NEW** `hosted.documentsDue.held.cancelled` | أُوقفت الفاتورة. | Invoice cancelled. | החשבונית בוטלה. |
| Stepper position (C only) | **NEW** `hosted.documentsDue.held.of` | {i} من {n} | {i} of {n} | {i} מתוך {n} |
| Stepper Next (C only) | reuse a `next` (e.g. `hosted.review.next`) or **NEW** `hosted.documentsDue.held.next` | التالي | Next | הבא |
| Approved | `hosted.clientBooks.holds.approved` | تمت الموافقة | Approved | אושר |
| Review requested | `hosted.clientBooks.holds.review` | طُلبت مراجعة | Review requested | נתבקשה בחינה מחדש |
| Ask the accountant | `hosted.issue.refusals.actions.askAccountant` | اسأل المحاسب | Ask the accountant | שאלו את רואה החשבון |
| Ask for help (no accountant) | `hosted.support.banner.ask` | اطلب المساعدة | Ask for help | בקשת עזרה |
| Enter a number by hand | `hosted.issue.refusals.actions.manualNumber` | أدخِل رقماً يدوياً | Enter a number by hand | הזנת מספר ידנית |
| Cancel the invoice | `hosted.issue.refusals.actions.cancelInvoice` | أوقف الفاتورة | Cancel the invoice | ביטול החשבונית |
| Issue without a number | `hosted.issue.refusals.actions.issueWithout` | أصدِر بلا رقم | Issue without a number | הפקה ללא מספר |
| Confirm line | `hosted.issue.refusals.actions.confirm` | {action}؟ | {action}? | {action}? |
| Confirm's Cancel | `hosted.documentsDue.cancel` | إلغاء | Cancel | ביטול |
| Stepper: held line (C) | `hosted.issue.refusals.ALLOCATION_HELD` | علّقت سلطة الضرائب رقم التخصيص. لم يصدر المستند. | The Tax Authority put the allocation number on hold. Nothing was issued. | רשות המסים עצרה את מספר ההקצאה. המסמך לא הופק. |
| Stepper: approved line (C) | `hosted.issue.refusals.actions.approved` | وافق المحاسب على إصدار الفاتورة المعلّقة بلا رقم. | Your accountant approved issuing the held invoice without a number. | רואה החשבון אישר להפיק את החשבונית העצורה ללא מספר. |
| Show original error (C) | `hosted.issue.refusals.actions.showOriginal` | عرض الخطأ الأصلي | Show original error | הצגת השגיאה המקורית |
| Issued one | `hosted.documentsDue.issuedOne` | صدر {document}. | {document} issued. | {document} הופק. |
| Issued / refused counts, confirm | `issuedN`, `refusedN`, `issueAllConfirm`, `issueN` | unchanged | | |
| Sent | `hosted.issue.help.sent` | أُرسلت. | Sent. | נשלח. |
| Failures | `hosted.documentsDue.issueFailed`, `markFailed`, `hosted.twoFactor.issuing.*` | unchanged | | |

The help draft for several items is the existing template (`hosted.issue.help.head` / `line`) with one line per item. The item lines need no new key.

## 6. Decisions

| # | Decision | Principle |
|---|---|---|
| D1 | Inline actions = the drawer's set, by status and accountant (section 0); nothing the owner can't do in the drawer. | ADR-560; spatial consistency (the same choices wherever the item shows) |
| D2 | Recommend **B**: held items grouped in a "Held · N" block per client; rows stay bare; a status word only for Approved and Review requested. | Basel: no clutter, group rather than chip every row; status only when it matters; 3 Fewest decisions |
| D3 | One **Ask the accountant** per block, not per row. | 3 Fewest decisions; 5 Calm (one push to the accountant, not N) |
| D4 | Cancel: **confirm in place, no undo**. | It is reported to the Tax Authority at once, so undo would be a lie; the drawer's own pattern |
| D5 | Issue without a number: **one tap + confirm in place**, from the row, without opening the drawer. | ADR-560 d4 ("one tap"); 1 Starts where they are |
| D6 | Enter a number by hand and Ask open the **issue drawer** (manual mode / help pane), prefilled. | Drawer-first (CLAUDE.md); reuse `ManualAllocationPanel`, `IssueHelpPane` |
| D7 | Holds survive a reload, because the To issue list reads them from the server (S3). No browser storage. | 4 Survives interruptions |
| D8 | Issue all never re-asks for a held item; its count excludes them. | Correctness; 5 Calm (no duplicate holds on the accountant's desk) |
| D9 | Issue all does **not** sweep approved items. Issuing without a number stays a deliberate tap per item. | ADR-560 (a tax decision with consequences); product question Q1 |
| D10 | The list polls holds only while a held item is shown (30 s + on focus). No new badge or count anywhere else. | 5 Calm; memory: waiting lists stay on their pages, no ✦ dot |
| D11 | Icons from the set only: `pending` (held), `success` (approved), `accountant`, `edit`, `overflow`, `support`. No new icon needed. | Icons only from our set |
| D12 | The accountant's desk is unchanged (no Issue all there). The entry number on its hold rows comes free with S2 and is optional. | Scope: owners issue |

## 7. Alternatives (wireframes: `mut-864-wireframes.html`, toggles A / B / C, ar / en / he, light / dark, scenario and simulation buttons)

- **A · The row keeps its place.** The held row stays where it was, with one status line under it. Its Issue button becomes the next thing the owner can do; the rest sit behind ⋯. Best: nothing moves. Costs: several held items mean several status lines and several Ask buttons. Learns from Gmail's inline failed-send actions and Linear's row status.
- **B · Held first, in its own block (recommended).** A "Held · N" block at the top of the client group: bare rows, one Ask for the block, Issue without a number on approved rows. Best: grouping, one message to the accountant, survives a reload as a calm, named place. Costs: an item moves from its row into the block (motion D1 makes the move legible). Learns from Stripe's "Needs attention" and Xero's "Awaiting approval".
- **C · Decide one by one.** After Issue all, a side drawer walks the held items ("Held · 1 of 3"), and a "Held · N" chip on the group head reopens it. Best: focus when there are many and the owner acts on each (no accountant). Costs: with an accountant there is usually nothing for the owner to decide, so the walk is a modal full of "Next". Learns from Xero's bank reconciliation and Superhuman's triage.

**Recommendation: B.** Most of the time the owner's real state is "waiting for the accountant". B gives that one calm, grouped place with one ask, keeps the normal rows untouched, and puts the one-tap approval where the owner already looks.

## 8. Phone

The phone has no Issue all, so it has no inline choices to add. It does have To issue, and an item held through the phone's wizard waits there too. Once S3 is on the wire, the phone's To issue row should show the same thing (pending icon; Approved + Issue without a number), opening the wizard on its held state. Recommendation: a phone child ticket after the portal one, for parity (memory: every issuing ticket gets a phone check). Not drawn here, at the dispatcher's instruction.

## 9. Server needs (for the planner)

| # | Need | Why |
|---|---|---|
| S1 | `POST /v1/documents-due/issue`: each `held` result carries `heldKey` (the item key the issue was held under). Additive. | Cancel and re-send from the list in the same session |
| S2 | `allocation_holds` stores the entry: `entryKind`, `entryId`, `shareOf` (nullable; set when the issue was `fromEntry`, drawer or batch). `AllocationHold` returns `entry`. Additive migration. | Reload; the drawer matches the approval by entry, not by date (fixes finding 3) |
| S3 | `GET /v1/documents-due` items carry `hold: { heldKey, status } | null`: the entry's open hold (HELD, REVIEW_REQUESTED, CONTINUE_APPROVED). | One read draws the list; the phone gets it for free |
| S4 | Issue all skips an item with an open hold: it answers `held` with the existing `heldKey` and sends no new Tax Authority request. | Finding 4: no duplicate holds |
| S5 | Issue all's ref takes an optional `heldKey`. For a `CONTINUE_APPROVED` hold, that item is issued with `withoutAllocation.heldKey` (the drawer's re-send, built server-side). 409 `ACCOUNTANT_APPROVAL_REQUIRED` otherwise. | The one tap from the row, without building an issue body in the list |
| S6 | An issue with `manualAllocation` for an entry with an open hold closes that hold (and, if the rules need it, tells the Tax Authority CANCEL for the held request first). | Finding 5: the desk would show an issued invoice as held |
| S7 (optional) | The ask's `help` takes `heldKeys[]`, so one message can name several holds, and the accountant's push opens them on the desk. | D3 |
| C1 (client) | `approvedHoldFor` matches by `entry` first; the drawer opened from a held row starts in the right mode (`IssueStart` gains `heldKey` and `byHand`). | F9, F10 |
| A1 (analytics) | `issue_allocation_decision` gains `where: drawer | issue_all` (contract bump), and the block's Ask counts as `issue_refusal_action` with `action: ask_accountant` and `where`. | Memory: never skip analytics events |

Technical questions for the planner (not Basel's): which date the S5 re-send uses (the hold's or today's; a later date may hit `DATE_BEFORE_LAST_DOCUMENT` if other documents went out in between), and whether S6 must report CANCEL to the Tax Authority before issuing with the manual number.

## 10. QA scenarios (release-qa, `qa/features/portal/documents-due.yaml`)

1. `issue-all-held-block`: Issue all with one item held (sandbox held dealer) → toast with the held count; the item is in "Held · 1"; Issue all's count excludes it.
2. `issue-all-held-reload`: reload → the held block is still there.
3. `issue-all-held-cancel`: ⋯ → Cancel the invoice → confirm → "Invoice cancelled."; the item is an ordinary row again.
4. `issue-all-held-approved`: the accountant approves on the desk → the owner's row shows Approved → Issue without a number → confirm → issued; the row leaves.
5. `issue-all-held-manual`: ⋯ → Enter a number by hand → the drawer opens in manual mode → issue → the row leaves; the accountant's desk no longer lists the hold.
6. `issue-all-held-ask`: Ask the accountant → sent; the accountant's conversation has the message with every held item.
7. `issue-all-held-no-accountant`: a profile with no accountant → ⋯ has Enter a number by hand, Cancel the invoice, Ask for help; no block Ask.

## 11. Questions for Basel (beyond the pick)

1. **Should Issue all also issue the items the accountant approved?** Recommended: **no**. Each one stays a deliberate tap with a confirm, because issuing without a number is the tax decision ADR-560 hands to the accountant and the owner should see each one go.
2. **One "Ask the accountant" for all of a client's held items, or one per item?** Recommended: **one per client block** (B). One message and one push to the accountant, and the message lists each item.
3. **After "Cancel the invoice", where does the item go?** Recommended: **back to To issue as an ordinary row** (nothing was issued, and the income still needs its document). The alternative is to move it to Not for invoice automatically; I'd not, because cancelling at the Tax Authority doesn't mean the owner won't issue it later.
4. **Phone parity:** show the held state and the one-tap approval on the phone's To issue rows, as a phone ticket after this one? Recommended: **yes**, after the portal, because the server work (S3) is shared.
