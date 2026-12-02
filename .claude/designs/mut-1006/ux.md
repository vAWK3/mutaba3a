# MUT-1006 Receipt AI fallback: UX, IA and flows

ux-architect, 2026-12-02. Wireframes: `wireframes.html` (same folder; toggles A/B/C, عربي/English, light/dark; steps 1–10 clickable).
Inputs: Basel's decisions of 2026-12-02 (not reopened), `research.md` (Haiku, snippets only), `ReceiptReview.tsx`, `receipt_review_sheet.dart` (ReviewMark none/read/check/needed/vendor), `YouApp.tsx` + `RowSwitch`, phone `settings_screen.dart`, DESIGN.md rows and autofill motion.

## 1. Information architecture

| Object | ar | en | he (portal) |
|---|---|---|---|
| The setting | قراءة الإيصالات بالذكاء الاصطناعي | Read receipts with AI | קריאת קבלות בבינה מלאכותית |
| A field the AI filled | (hint) من الذكاء الاصطناعي — تحقّق منه | From AI — check it | מבינה מלאכותית — כדאי לבדוק |
| A category the AI picked | (hint) مقترحة | Suggested | מוצעת |
| The monthly cap | قراءات هذا الشهر | This month's AI reads | קריאות החודש |

No new page, no new nav item. One setting (per person, server-side, shared by all devices), two field hints, one cap line.

Where it lives:
- **Portal:** You › App › التفضيلات / Preferences, a `RowSwitch` under "Share anonymous usage" (same group, same pattern: an opt-in about data leaving). `sub` holds the consent line and, when on, the month's count.
- **Phone:** Settings › الخصوصية / Privacy, a `SwitchListTile` under the usage switch (the phone's existing home for "share usage").
- **iPad:** the phone's settings and review sheet at iPad width; nothing differs materially, so no separate iPad layout.
- **Not on:** home (no totals, no promos), the receipts list (except alternative C's cap line), signed-out local mode (no server: nothing is shown).

Entry points (recommended B): (1) the review of a receipt OCR left incomplete, the moment the gap is in front of them; (2) the switch under You/Settings, to turn it off or on later.

## 2. Journey

**First time (Solo plan, phone).** Pays for groceries for a client meeting at שופרסל, snaps the receipt from the Add tab. The review sheet says "2 to fill": vendor and total are empty, date is read. Under the header, one line: «اقرأ الناقص بالذكاء الاصطناعي» with [اقرأ] and the consent line. Taps اقرأ. The two rows shimmer for a few seconds, then fill: שופרסל and 184.90, each marked «ذكاء اصطناعي · تحقّق»; category shows ضيافة, «مقترحة». Glances at the photo, approves. Next week on the portal the setting is already on (same account).

**Hundredth time.** Receipts arrive mostly complete; when OCR misses, the review simply opens a moment later with the gaps filled and marked. They never see the offer again. Once a month, if they hit the cap, one muted line says when it resets; they type the missing total by hand as before.

## 3. Flows and edges (recommended B)

1. **Offer → on.** Paid plan, setting off, offer never answered, OCR left ≥1 of date/total/vendor empty (or total low-confidence). Review shows the offer above the fields. [اقرأ] = consent: server stores `aiReading=on` (+ consent timestamp, sub-processor version), reads this receipt. [ليس الآن] = stores `offerAnswered`, offer never shows again on any device. Both stay reversible under You.
2. **Reading.** Header «جارٍ قراءة الإيصال…» (existing string, no new one: the person doesn't need to know which engine). Only the empty fields shimmer; filled fields stay editable. Approve is disabled only while a field it needs is still reading.
3. **Filled.** AI values land only in fields still empty and untouched, with the existing autofill underline (MUT-775 motion) and the AI hint. A low-confidence total the person hasn't touched is replaced in place (French bill: OCR read "Total HT 68,00", AI puts 74.80 TTC); its hint changes from «من الإيصال — تحقّق منه» to the AI hint. If the person is typing in a field, it is never replaced.
4. **Category.** Vendor known → last category, existing «آخر فئة لهذا المورّد». Vendor new → AI picks one of the profile's own categories, hint «مقترحة». No match → field stays empty (never creates one).
5. **Approve.** Same as today. Hints disappear once filed; source is kept on the record for audit, not shown.
6. **Failed / timeout.** OCR result stands. No line, no error, no retry button (silent per decision). The empty fields show «مطلوب» as today.
7. **At cap.** OCR result stands; one muted line where the offer would be: «انتهت قراءات هذا الشهر · تتجدّد 1 كانون الثاني». The You row says the same. No upsell, no badge.
8. **Turned off.** Switch under You. Takes effect on the next receipt; a reading already running finishes. The offer does not come back.
9. **Starter.** No row under You, no offer, no hints. Signed-out local mode: same.
10. **Downgraded to Starter while on.** Reading stops at once; the row disappears; the stored choice is kept, so upgrading again brings it back on without asking (consent already given; the sub-processor named didn't change). If the sub-processor changes, the stored consent is void and the offer shows again.
11. **Second device.** Setting and `offerAnswered` are server-side; the phone and portal agree. An offer answered on one device is gone on the other at next load.
12. **Accountant uploading to a client's books.** The uploader's choice counts; the plan and the cap are the client organization's, whose books the receipt is in (planner, 2026-12-02). The client sees AI hints on fields in review like any other. Privacy (planner): Google Cloud (Vertex AI) is MTB3A's own optional sub-processor in the one MTB3A privacy policy every account accepts, so the client's terms already name it.
13. **Offline phone.** Capture queues as today; reading (OCR then AI) happens when the server gets the image. The offer can only appear in a review that has OCR results, so it never shows offline.
14. **Undo.** Every AI value is an ordinary editable field; clearing it is the undo. No confirmation anywhere.

## 4. State inventory

| Screen | States |
|---|---|
| You › App (portal) / Settings › Privacy (phone) | Starter or signed out: no row · Off: switch off, consent line · On: switch on, consent line + «37 من 100 هذا الشهر» · On at cap: consent + cap line · Saving: switch busy (`RowSwitch busy`) · Save failed: switch returns, existing toast |
| Review (portal drawer / phone sheet) | OCR complete: unchanged · OCR incomplete, AI off, offer unanswered (paid): offer line · Same, offer answered or Starter: unchanged · Reading: «جارٍ قراءة الإيصال…», empty fields shimmer · Filled: AI hints + underline · Total replaced · Category suggested · At cap: cap line · AI failed: unchanged (fields «مطلوب») · Filed: existing done state |
| Receipts list / home | No change in B (no badges, no totals) |

Phone marks: AI fields use the existing `check` mark (butter) with the label «ذكاء اصطناعي · تحقّق» / "AI · Check"; the AI category uses the `vendor` mark style (lavender) with «مقترحة». Portal: hint in `--text-label`, `check` tone as today's unsure hint. No new colour role.

## 5. Copy deck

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
| receipts.review.fromAi | من الذكاء الاصطناعي — تحقّق منه | From AI — check it | מבינה מלאכותית — כדאי לבדוק |
| receipts.review.suggested | مقترحة | Suggested | מוצעת |
| phone mark | ذكاء اصطناعي · تحقّق | AI · Check | (phone: per its locales) |

`{date}` = the 1st of next month via `getLocale` (Levantine months: «1 كانون الثاني»). Reused unchanged: `reading`, `fromReceipt`, `fromReceiptUnsure`, `fromVendor`, `approve`. All Hebrew and Arabic need a native read; nothing translated word for word.

## 6. The three alternatives

| | Thesis | Q1 entry | Q2 AI fields | Q3 cap / Starter | Best at | Costs | Learns from |
|---|---|---|---|---|---|---|---|
| **A** | A quiet switch under You only | You › App / Settings › Privacy | Look like OCR fields; uncertain ones say «من الإيصال — تحقّق منه»; category «مقترحة» | Cap line under You only; review silent. Starter: no row | Calm, least code | Few will ever find it; source hidden from the reviewer | Expensify (one settings place) |
| **B** | Offered the moment OCR leaves a gap; one tap is consent and reads this receipt | Offer line in the review + the switch | Each field names its source («من الذكاء الاصطناعي — تحقّق منه»), underline; category «مقترحة» | One line in the review where the gap remains + You row. Starter: nothing | Starts where they are; consent asked at the moment it matters; reviewer sees the source | A one-time line in the review; needs `offerAnswered` | Expensify's fallback at the failure moment; Dext's review-first default |
| **C** | Asked once at a natural moment: the first receipt after upgrading to a paid plan | A card/sheet over the receipts list, then the switch | Receipt-level line «ملأ الذكاء الاصطناعي حقلين — تحقّق منهما», fields only underlined | Line at the top of the receipts list. Starter: nothing | One clear decision, then never again | Asks before the person has felt the problem; collides with the "plan upgraded" moment; a modal | Zoho's receipt-level "unreadable" state |

**Recommendation: B.** Principle 1 (*starts where they already are*) and 2 (*nothing to set up*): the question is asked only when an empty field is in front of them, so the answer is obvious and needs no explainer. It also satisfies research "avoid #5" (AI values must not look identical to OCR values) with the hint pattern people already read on every review (Familiarity). C asks too early (before the need), A asks never.

## 7. Decisions

1. **Offer in the review, once (B).** *Starts where they are* + *Calm*: shown only on a review with a gap, on a paid plan, setting off, never answered. One answer, either way, ends it. Research: Expensify "enter details manually" at the failure moment; Ramp keeps reminders off by default.
2. **Consent is the offer's own line, not a dialog.** *Fewest decisions*: the tap that reads this receipt is the consent; the line names the processor and region (Ramp states where processing happens; Expensify's hidden human transcription is the anti-pattern).
3. **Per-field source hint, reusing the "check it" tone.** *Says only what's needed* + research avoid #5. AI values are always "check", never the quiet ✓, because the AI fills exactly where OCR failed.
4. **No new reading copy, no engine name while reading.** *Says only what's needed*: the person waits for "the receipt", not for a vendor.
5. **Failure is silent; the cap gets one line with a date.** Decided by Basel; the date lets them choose to type now or wait (research: Expensify's unclear cap is the anti-pattern).
6. **Starter sees nothing.** Decided. Note: research "avoid #2" (Wave's unexplained lock) argues the opposite; Basel's rule wins and no upsell is added.
7. **Setting in the usage-switch group on both apps.** *Familiarity*: the same kind of choice sits in the same place.
8. **Downgrade keeps the stored choice; a sub-processor change voids it.** *Nothing to set up* + responsibility (consent names a specific processor).
9. **No new assets.** The underline is MUT-775's autofill motion; the marks reuse ReviewMark styles.

## 8. /apple-design review of B

- **Response (§1):** the offer's [اقرأ] shows the shimmer on press, on the same frame; the switch flips optimistically (`RowSwitch busy` only if the save is slow).
- **Interruptibility (§3):** fields stay editable while reading; a late AI value never overwrites a field the person touched (already the late-suggestion rule in `ReceiptReview`).
- **Spatial consistency (§7):** the offer collapses in place into the reading state; nothing new slides in. Values arrive in their own fields, underline drawn from the reading direction (right in RTL, already in hosted.css).
- **Feedback, four kinds (§16):** status = reading line; completion = filled fields; warning = cap line; error = none by decision (the «مطلوب» field is the next step).
- **Responsibility (§16.3):** ask at the right moment, only for what's needed, transparently: the offer does exactly that.
- **Agency:** "Not now" is a first-class button, and the switch is always one place away.
- **Reduced motion (§14):** shimmer becomes a static dimmed field; underline shows the still (the MUT-775 rule).
- **Accessibility:** offer buttons ≥44pt; the AI hint is announced with the field ("Total, 184.90, From AI — check it"); butter/lavender marks carry text, not colour alone.
- **Finding:** in C the modal stacked on the plan-upgraded celebration would break *Purpose* (two asks in one moment); one more reason against C.

## 9. Claude Design brief

**No new assets needed.** No sparkle/AI icon (the word carries it, and an icon would be a new metaphor to learn); the fill uses the existing autofill motion (`docs/design/motion/2026-11-27/autofill`); marks reuse ReviewMark styles and portal hint tones. The receipt photos in the wireframe are seeded content, not assets.

## 10. Open items for the planner (not UX)
- Cap counted per calendar month (reset date = the 1st) or per billing period; copy works either way.
- Answered by the planner: the cap is per calendar month (as every MTB3A meter, `usage/month.ts`); a client's books need no extra terms (edge 12); downgrade keeps the choice, and a new consent version asks again (matches MUT-1013's consent version).
- Research gaps: no Arabic/Hebrew wording found in similar apps; all copy needs a native read.
