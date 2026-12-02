# MUT-1006 Receipt AI fallback: UX, IA and flows (chosen design)

ux-architect, 2026-12-02. Wireframes: `wireframes.html` (same folder; عربي/English, light/dark; steps 1–10 clickable).
Basel's pick (his words): "A as always, but B as the one-line offer". That means a quiet switch under You, plus a one-line offer in the review the moment OCR leaves a gap.
Inputs: Basel's decisions of 2026-12-02, `research.md`, `ReceiptReview.tsx`, `receipt_review_sheet.dart` (ReviewMark none/read/check/needed/vendor), `YouApp.tsx` + `RowSwitch`, phone `settings_screen.dart`, DESIGN.md.

## 1. Information architecture

| Object | ar | en | he (portal) |
|---|---|---|---|
| The setting | قراءة الإيصالات بالذكاء الاصطناعي | Read receipts with AI | קריאת קבלות בבינה מלאכותית |
| The offer | اقرأ الناقص بالذكاء الاصطناعي | Fill the gaps with AI | השלמת החסר בבינה מלאכותית |
| The monthly cap | قراءات هذا الشهر | This month's AI reads | קריאות החודש |

One setting: per person, stored on the server, shared by every device. One offer, answered once. There is no new page, nav item, hint or icon.

Where it lives:
- **Portal:** You › App › التفضيلات / Preferences. It is a `RowSwitch` under "Share anonymous usage", the same kind of choice in the same place. `sub` holds the consent line. When the switch is on, `sub` also holds the month's count, or the cap line at the cap.
- **Phone:** Settings › الخصوصية / Privacy, a `SwitchListTile` under the usage switch. The rows match the portal's.
- **Review (portal drawer, phone sheet):** the one-line offer, only when the conditions in §3.1 hold.
- **iPad:** the phone's settings and review sheet at iPad width. Nothing differs materially, so it has no separate layout.
- **Never on:** home, the receipts list, signed-out local mode, Starter.

## 2. Journey

**First time (Solo plan, phone).** They pay at שופרסל for a client meeting and snap the receipt from the Add tab. The review says "2 to fill": vendor and total are empty, and the date was read. Under the header is one line: «اقرأ الناقص بالذكاء الاصطناعي», with [اقرأ] [ليس الآن] and the consent line. They tap اقرأ. The two empty rows shimmer, then fill with שופרסל and 184.90, each marked «تحقّق» like any unsure reading. The category shows ضيافة with a quiet ✓. They glance at the photo and approve. The next week, the portal has it on already.

**Hundredth time.** Gaps fill by themselves a moment after the review opens, and they look like any other reading. They never see the offer again. If they reach the cap, the review simply leaves the gaps (fields «مطلوب»), and the line with the reset date is under You.

## 3. Flows and edges

1. **Offer.** It shows when all of these hold:
   - the plan is paid;
   - the switch is off;
   - the offer is unanswered for the current consent version;
   - OCR left date, total or vendor empty, or read the total with low confidence.

   The AI is off, so the cap never applies here. [اقرأ] is the consent: the server stores `on`, the consent version and the time, and then reads this receipt. [ليس الآن] stores `offerAnswered` and hides the offer on every device. Either answer can be changed later with the switch.
2. **Switch.** Off to on from You is also consent, with the consent line beside it. The next incomplete receipt is read; past receipts are not re-read.
3. **Reading.** The header shows «جارٍ قراءة الإيصال…» (an existing string). Only the empty fields shimmer, and the rest stay editable. Approve waits only on a field it needs.
4. **Filled.** AI values go only into fields that are still empty and untouched. They carry the same hint as an unsure OCR value, «من الإيصال — تحقّق منه». The phone uses the `check` mark. There is no source label and no underline.
5. **Total replaced.** OCR read the French bill's "Total HT 68,00" with low confidence, and the person hasn't touched it. The AI puts 74.80 (TTC) in its place, and the hint stays «تحقّق منه». A field the person is editing is never replaced.
6. **Category.** For a known vendor, the last category is used, with the existing «آخر فئة لهذا المورّد» and the MUT-775 underline. For a new vendor, the AI picks one of the profile's categories. It looks like any prefilled field: «من الإيصال», the same underline on the portal, a ✓ on the phone. If nothing matches, the field stays empty. The AI never creates a category.
7. **Failed or timeout.** The OCR result stands silently. Empty fields show «مطلوب», as today.
8. **At cap.** The review stays silent, and the offer never shows. Under You: «انتهت قراءات هذا الشهر · تتجدّد 1 كانون الثاني». The cap counts per calendar month and resets on the 1st.
9. **Turned off.** It takes effect on the next receipt; a reading already running finishes. The offer does not come back.
10. **Starter.** There is no row, no offer, and no change in the review.
11. **Downgraded to Starter while on.** Reading stops, the row disappears, and the choice is kept. Upgrading brings it back on.
12. **New consent version (sub-processor changes).** The switch turns off until the person agrees. The offer shows again at the next incomplete receipt, and the switch under You shows the new consent line.
13. **Second device.** The setting, `offerAnswered` and the consent version are server-side, so the phone and portal agree at the next load.
14. **Accountant uploading to a client's books.** The uploader's opt-in counts. The plan and the cap belong to the client organisation whose books the receipt is in. The consent line is the same, since MTB3A has one privacy policy. A Starter client's books: no AI and no offer, even for a paid accountant.
15. **Offline phone.** Capture queues as today. The offer needs OCR results, so it never shows offline.
16. **Undo.** Every value is an ordinary editable field, so clearing it is the undo. There are no confirmations.

## 4. State inventory

| Screen | States |
|---|---|
| You › App (portal) and Settings › Privacy (phone) | Starter or signed out: no row. Off: switch off with the consent line. On: switch on, consent line and «37 من 100 هذا الشهر». On at cap: consent line and the cap line. New consent version: switch off with the new consent line. Saving: `RowSwitch busy`. Save failed: switch returns, existing toast. |
| Review (portal drawer and phone sheet) | OCR complete: unchanged. Gap, switch off, offer unanswered, paid: offer line. Gap, offer answered or Starter: unchanged. Reading: «جارٍ قراءة الإيصال…» with empty fields shimmering. Filled or total replaced: «تحقّق منه» hints. Category suggested: like a prefilled field. At cap, or AI failed: unchanged, fields «مطلوب». Filed: existing done state. |
| Receipts list and home | No change. |

## 5. Copy deck (new strings only)

| Key (suggested) | ar | en | he |
|---|---|---|---|
| receiptAi.toggle | قراءة الإيصالات بالذكاء الاصطناعي | Read receipts with AI | קריאת קבלות בבינה מלאכותית |
| receiptAi.consent | تُرسَل الإيصالات الناقصة إلى Google Cloud Vertex AI (الاتحاد الأوروبي). | Receipts with missing fields go to Google Cloud Vertex AI (EU). | קבלות עם שדות חסרים נשלחות ל-Google Cloud Vertex AI (האיחוד האירופי). |
| receiptAi.privacyLink | الخصوصية | Privacy | פרטיות |
| receiptAi.used | {used} من {cap} هذا الشهر | {used} of {cap} this month | {used} מתוך {cap} החודש |
| receiptAi.atCap | انتهت قراءات هذا الشهر · تتجدّد {date} | This month's AI reads are used · Resets {date} | קריאות החודש נוצלו · מתאפס ב-{date} |
| receiptAi.offer | اقرأ الناقص بالذكاء الاصطناعي | Fill the gaps with AI | השלמת החסר בבינה מלאכותית |
| receiptAi.offerRead | اقرأ | Read | קריאה |
| receiptAi.offerNotNow | ليس الآن | Not now | לא עכשיו |

- `{date}` is the 1st of next month, through `getLocale`, with Levantine months («1 كانون الثاني»).
- These are reused unchanged: `reading`, `fromReceipt`, `fromReceiptUnsure`, `fromVendor`, `approve`. The phone's `check` and `read` marks are reused too.
- Arabic and Hebrew need a native read.

## 6. Decisions

1. **The switch lives with the usage switch, under You and Privacy.** Principle: *Familiarity* (the same kind of choice in the same place). Research: Expensify keeps scanning settings in one place.
2. **A one-line offer in the review, answered once.** Principles: *Starts where they already are* and *Calm*. Research: Expensify's fallback at the moment a scan fails, and Ramp's reminders, which are off by default.
3. **The tap on the offer is the consent, and the line names the processor and region.** Principle: *Fewest decisions*. Research: Ramp says plainly where processing happens. Expensify's hidden human transcription is what to avoid.
4. **AI values look like unsure OCR values (Basel's pick).** Principle: *Says only what's needed*. The person's job is the same either way: check this field. Research avoid #5 asked for a visible source. The "check it" tone still marks every AI value for a look, and the source is kept on the record, not shown.
5. **Failure is silent, and the cap line lives under You only.** Basel's decisions plus *Calm*. Research: Expensify's unclear cap is the anti-pattern, so the line gives the number and the date.
6. **Starter sees nothing.** Decided. Research avoid #2 argues for explaining the lock; Basel's rule wins.
7. **No new assets.** Fields fill like any reading, and the category uses the MUT-775 underline.

## 7. /apple-design pass (chosen design)

- **Response (§1):** [اقرأ] starts the shimmer on press, on the same frame. The switch flips optimistically, with `busy` only if the save is slow.
- **Interruptibility (§3):** fields stay editable during reading. A late AI value never overwrites a field the person touched (the existing late-suggestion rule).
- **Spatial consistency (§7):** the offer collapses in place into the reading header. Values arrive in their own fields, and nothing slides in.
- **Feedback kinds (§16):** status is the reading line. Completion is the filled fields. The cap is a warning placed where the person controls it (under You). Error is none by decision, and «مطلوب» is the next step.
- **Responsibility (§16.3):** consent is asked at the moment of need, for one named processor. A new version asks again and turns the switch off until the person agrees.
- **Agency (§16.2):** "Not now" is a full button, and the switch is always one place away. Undo is editing.
- **Simplicity (§16.6):** one hint vocabulary for every reading, so there is nothing new to learn.
- **Reduced motion (§14):** the shimmer becomes a static dimmed field, and the underline shows the still (MUT-775 rule).
- **Accessibility (§16.5):** the offer buttons are at least 44pt. The hint is read with its field ("Total, 184.90, From the receipt — check it"). Marks carry text, not colour alone.
- **Finding, Craft (§16.7):** a category the AI guessed gets a quiet ✓ on the phone, the same as a category read with certainty. That follows the pick ("like any prefilled field"). If testing shows people miss wrong guesses, the fix is the `check` mark, not a new label.

## 8. Changed from what Basel saw

- There is no A/B/C switcher. One design: A's switch, field look and cap line, plus B's offer.
- B's "From AI — check it" hint and the «مقترحة» / "Suggested" category hint are gone. AI fields use «من الإيصال — تحقّق منه», and the AI category uses «من الإيصال».
- On the portal, AI-filled fields lose B's underline. Only the category keeps it, as for any prefilled category.
- The cap line is no longer in the review, only under You. The offer never shows at the cap.
- Who owns the cap changed for accountant uploads: the client organisation whose books the receipt is in, not the uploader's plan.
- A new consent version turns the switch off and shows the offer again. Before, it only showed the offer again.

## 9. Considered (ruled out by the pick)

- **B as a whole:** a per-field "From AI" source label and the cap line in the review. Basel kept only its offer.
- **C:** a card asked once at the first receipt after an upgrade, with a receipt-level line "AI filled 2 fields". It asked before the need and would have collided with the plan-upgraded moment.

## 10. Claude Design brief

**No new assets are needed.** There is no AI icon, and the fills reuse the existing autofill motion (`docs/design/motion/2026-11-27/autofill`) and the ReviewMark styles. The receipt photos in the wireframes are seeded content.
