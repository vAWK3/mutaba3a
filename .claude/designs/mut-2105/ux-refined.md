# MUT-2105 UX, refined: alternative A (a focused drawer)

epic-ops ux-architect, 2026-12-19. Basel picked **A** (relayed 2026-12-19 03:45). This file replaces `ux.md` §3–§8 for the build; `ux.md` stays as the record of the three alternatives. Wireframe: `wireframes.html` (A marked chosen; B and C still reachable, marked not chosen).

Decisions applied (taken, not reopened): Malafat-firm owners edit Page and font on the phone (the one editable row on `FirmInvoicingScreen`); three families in every language; the "Page and font" link from a document preview is Later; the server gives `effectivePageLayout` and `pageLayoutCustomised` (the default state shows the style's native numbers, family IBM Plex); the preview POST takes an unsaved `pageLayout` and answers `X-Page-Count`; bounds come from the server (`pageLayoutBounds`) and the UI follows them. Basel's answer on "smallest margins" (inbox `mut-2106-1219034246`, option A): **top 0.9–5.0 cm, bottom 1.8–5.0 cm, right and left 0.5–5.0 cm**, step 0.1; text size 8–16 pt step 0.5; line spacing 1.0–2.0 step 0.1.

## 1. What A is, in one paragraph

Branding › Documents gets one row, «الصفحة والخط», whose value is «افتراضي» or a summary (`A4 · Frank Ruhl 11 · رسمي`). It opens a wide drawer (`?pageLayout=1`): the real server PDF on the start side with the sample switcher and a page-count chip when the sample runs over one page, the controls on the end side (page size; margins on a page diagram with four fields at their physical sides; body font; heading font; text size; line spacing; heading size), and a footer with Reset (start) and Cancel · Save (end). On the phone, Settings › the profile › Invoicing has the same row; it opens a screen with a preview strip on top and the same controls below (sliders, segmented controls, two bottom sheets for margins and fonts), Save pinned while there is something to save, Reset last.

## 2. The /apple-design pass (each finding names its principle)

| # | Finding | Principle | Refinement |
|---|---|---|---|
| R1 | Never-customised profiles showed Assistant selected; MTB3A actually prints IBM Plex today. | Familiarity (what you see is what prints); Craft | The default state shows `effectivePageLayout`: the style's native margins, 9.5 pt, 1.3, Standard, **IBM Plex** selected. |
| R2 | One range (0.5–5) for all four margins; Basel set top 0.9 and bottom 1.8. | Responsibility (don't let a footer band or running header be cut) | Each side has its own minimum from `pageLayoutBounds`; fields, sliders and the range line read them (no number is written in the client). |
| R3 | Read-only (Bookkeeper, import pending) showed disabled controls, which read as broken. | Simplicity; Craft | Read-only shows the values as plain rows (and the same preview), no controls, one line «التعديل للمالك فقط». |
| R4 | ✕, Escape, the overlay or Back threw the draft away: one stray click on the scrim loses nine fields. | Agency (forgiveness); survives interruptions | Only **Cancel** discards. ✕ / Escape / scrim / Back close and keep the draft for the session; reopening the drawer restores it. Phone: leaving the screen keeps the draft on the device, restored next time. No "discard?" dialog. |
| R5 | The phone's Save was always pinned (disabled at rest). | Simplicity; Calm | Save appears only while the draft differs from the saved layout, and leaves the same way it came (Spatial consistency). |
| R6 | After Save the drawer closed and the change was only a toast away. | Feedback (completion); Spatial consistency | The drawer returns to its row; the row's new summary carries the house saved-row tint (`--accent-subtle`) once, plus the toast «حُفظ». Same on the phone row. |
| R7 | The preview dims and spins on every keystroke. | Response (no flicker); Calm | The draft and the field react at once; the PDF request leaves after the existing debounce; the "updating" dim and spinner appear only if the answer takes longer than 400 ms (existing LOADER_DELAY_MS / MMotion.loaderDelay), and the previous page stays (`keepPrevious`). |
| R8 | Page count was measured on the client. | Craft (one source) | The chip reads `X-Page-Count`; shown only when > 1 («صفحتان», «3 صفحات»). |
| R9 | The number fields: what happens on a typed 9? | Feedback (validate inline, not on submit) | Commit on blur or Enter; the value clamps to the bound and the range line shows under that field until the next valid edit. Arrow keys step by the server step. |
| R10 | Drawer at narrow widths. | Flexibility | ≥ 760 px two columns; < 760 px the preview stacks on top at full width and a tap opens it full screen (`letterhead_preview_opened {source: page_layout}`). The drawer fills the screen at 375 px (DESIGN.md). |
| R11 | Margin fields need names for a screen reader that the diagram gives sighted people. | Accessibility | Each field is labelled «الهامش العلوي، سم» etc.; reading order Top, Right, Bottom, Left in both languages (paper order, not text order). Phone sliders announce the value with the unit. |
| R12 | Reset was a quiet text button beside Cancel/Save. | Agency; Grouping & mapping | Reset stays at the footer's start, away from Save, shown only when the saved layout is customised; one tap, Undo in the toast for 6 s. |
| R13 | Two sheets on the phone (margins, fonts) could stack. | Spatial consistency | A sheet rises from its row and returns to it; a font choice closes its sheet on tap; the margins sheet has Done. Never a sheet on a sheet. |
| R14 | 409 replaced the draft in the invoicing pattern. | Agency | Kept from `ux.md`: banner with Save mine / Show saved; the draft is never lost. |

## 3. Final state inventory

| Surface | States |
|---|---|
| Portal row (Documents tab) | loading (skeleton with the tab) · default «افتراضي» · customised (summary) · just saved (summary tinted once) · flag off (absent) · import pending / Bookkeeper (row opens the read-only drawer) |
| Portal drawer | loading (controls skeleton, placeholder page) · default (native numbers, IBM Plex, no Reset) · customised (Reset shown) · draft restored (opened with a kept draft; Save on) · dirty (Save on) · field out of range (range line under that field) · saving (Save busy, label kept; controls stay editable, a second Save waits) · saved (closes to the row) · 409 banner · save failed («تعذّر الحفظ.» banner, Save again) · read-only (values as rows, no footer) |
| Preview (portal and phone) | first draw (placeholder page) · updating (previous page dimmed, spinner, only after 400 ms (existing LOADER_DELAY_MS / MMotion.loaderDelay)) · one page · more pages (chip) · failed (message + Try again; Save still works) · full screen (phone; portal < 720 px) · offline (phone: last page dimmed, «بلا اتصال») |
| Phone row (Invoicing, and the firm screen) | default · customised · just saved (tint) · flag off or server without the feature (absent) |
| Phone screen | loading · default · customised (Reset row) · draft restored · dirty (Save shown) · saving · saved (back to the row) · 409 banner · save failed · offline (Save disabled, edits kept) · read-only (values as rows, preview works) |
| Margins sheet | four sliders at their sides, each from its own minimum · Done |
| Font sheet | three families in their own faces, the selected one with `check`; tap selects and closes |
| Toasts | «حُفظ» · «عاد إلى الافتراضي» + تراجع (6 s) · after Undo «حُفظ» |

## 4. Final copy deck (ar · he · en)

Glossary: business = مصلحة / עסק; owner = **مالك / בעלים / Owner** (G15); Bookkeeper = مسؤول الحسابات. `{min}`/`{max}` come from `pageLayoutBounds`.

| Key | ar | he | en |
|---|---|---|---|
| pageLayout.title | الصفحة والخط | עמוד וגופן | Page and font |
| pageLayout.default | افتراضي | ברירת מחדל | Default |
| pageLayout.pageSize | حجم الصفحة | גודל עמוד | Page size |
| pageLayout.a4 · letter | A4 · Letter | A4 · Letter | A4 · Letter |
| pageLayout.margins | الهوامش | שוליים | Margins |
| pageLayout.top · bottom · right · left | أعلى · أسفل · يمين · يسار | עליון · תחתון · ימין · שמאל | Top · Bottom · Right · Left |
| pageLayout.marginTopA11y (and siblings) | الهامش العلوي، سم · الهامش السفلي، سم · الهامش الأيمن، سم · الهامش الأيسر، سم | שוליים עליונים, ס״מ · שוליים תחתונים, ס״מ · שוליים ימניים, ס״מ · שוליים שמאליים, ס״מ | Top margin, cm · Bottom margin, cm · Right margin, cm · Left margin, cm |
| pageLayout.cm | سم | ס״מ | cm |
| pageLayout.rangeCm | من {min} إلى {max} سم | בין {min} ל-{max} ס״מ | From {min} to {max} cm |
| pageLayout.range | من {min} إلى {max} | בין {min} ל-{max} | From {min} to {max} |
| pageLayout.bodyFont | خط النص | גופן הטקסט | Body font |
| pageLayout.headingFont | خط العناوين | גופן הכותרות | Heading font |
| pageLayout.family.Sans · Serif · Plex | Assistant · Frank Ruhl · IBM Plex | Assistant · Frank Ruhl · IBM Plex | Assistant · Frank Ruhl · IBM Plex |
| pageLayout.fontSample | متابعة · מעקב · Invoice 1,250 | (same) | (same) |
| pageLayout.textSize | حجم الخط | גודל גופן | Text size |
| pageLayout.pt | pt | pt | pt |
| pageLayout.lineSpacing | تباعد الأسطر | מרווח שורות | Line spacing |
| pageLayout.headingSize | حجم العناوين | גודל כותרות | Heading size |
| pageLayout.scale.COMPACT · STANDARD · FORMAL | مدمج · قياسي · رسمي | קומפקטי · רגיל · רשמי | Compact · Standard · Formal |
| pageLayout.reset | إعادة الضبط | איפוס | Reset |
| pageLayout.resetDone | عاد إلى الافتراضي | חזר לברירת המחדל | Back to default |
| pageLayout.undo | تراجع | ביטול | Undo |
| pageLayout.save · saved · cancel | حفظ · حُفظ · إلغاء | שמירה · נשמר · ביטול | Save · Saved · Cancel |
| pageLayout.done | تم | סיום | Done |
| pageLayout.readOnly (and `hosted.branding.readOnly`) | التعديل للمالك فقط | רק בעלים יכולים לערוך | Only an owner can edit |
| pageLayout.conflict | حفظ شخص آخر تغييرات قبل قليل. | מישהו אחר שמר שינויים הרגע. | Someone else saved changes just now. |
| pageLayout.keepMine · showSaved | حفظ تغييراتي · عرض المحفوظ | לשמור את שלי · להציג את השמור | Save mine · Show saved |
| pageLayout.saveFailed | تعذّر الحفظ. | השמירה נכשלה. | Couldn't save. |
| pageLayout.previewFailed | تعذّر عرض المعاينة. | לא ניתן להציג תצוגה מקדימה. | Couldn't show the preview. |
| pageLayout.retry | إعادة المحاولة | ניסיון חוזר | Try again |
| pageLayout.offline | بلا اتصال | אין חיבור | Offline |
| pageLayout.pages (n ≥ 2) | صفحتان · {n} صفحات (3–10) · {n} صفحة (11+) | {n} עמודים | {n} pages |
| sample switcher | existing `hosted.invoicing.design.sample.*` | existing | existing |

Summary value format: `{pageSize} · {bodyFamily} {size} · {headingScale}` (size without `.0`: `11`, `10.5`). Hebrew is proposed until the copy pass; the Arabic goes through `/arabic-copy-pass`.

## 5. API from the caller's side (final)

- `GET /v1/business-brand` → `{ version, pageLayout, pageLayoutCustomised, effectivePageLayout, pageLayoutBounds, … }`. The editor always shows `effectivePageLayout`. `pageLayoutBounds = { marginTop:{min:0.9,max:5,step:0.1}, marginBottom:{min:1.8,max:5,step:0.1}, marginRight:{min:0.5,…}, marginLeft:{min:0.5,…}, baseFontSize:{min:8,max:16,step:0.5}, lineHeight:{min:1,max:2,step:0.1} }` (name is the planner's; the clients read the bounds from the server, never from a constant of their own).
- `PUT /v1/business-brand` `{pageLayout:{…all fields, fonts as Sans|Serif|Plex}}`, `If-Match` → 200 record. Reset: `{pageLayout:null}`. Undo after reset: `PUT` of the previous layout with the new version. Errors: 409 `VERSION_MISMATCH` (banner), 422 `VALIDATION {field}` (range line under the field), 409 `BRAND_IMPORT_PENDING` (read-only), 403 (read-only; not reachable from the UI), 422 `PAGE_LAYOUT_OFF` (flag turned off while open: close the editor, hide the row).
- `POST /v1/issuing/letterhead/preview/pdf` with `pageLayout` (unsaved) → PDF + `X-Page-Count`.

## 6. Analytics (final, names as in `events.json`)

| Event | Fires when |
|---|---|
| `brand_page_layout_opened {surface}` | the drawer opens (row or URL) / the phone screen opens, read-only opens included (a Bookkeeper's look is still use). |
| `brand_page_layout_saved {surface, fields[], page_size, heading_scale, body_family, heading_family, from_default}` | a save returns 200 (Save, or Save mine after a 409). Not on Undo. |
| `brand_page_layout_reset {surface}` | the reset PUT returns 200. |
| `letterhead_preview_opened {source: page_layout}` | the preview opens full screen from the editor. |

## 7. Acceptance criteria

### MUT-2107 portal (mini-crm)

1. With `page_layout` on and look V2 on, Branding › Documents shows the row «الصفحة والخط» with «افتراضي» while `pageLayoutCustomised` is false, else `{pageSize} · {bodyFamily} {size} · {headingScale}`.
2. With the flag off the row is absent, `?pageLayout=1` opens nothing and is removed from the URL.
3. The row opens a drawer by URL key `pageLayout=1`; Back closes it; reloading the URL reopens it.
4. Never customised: the drawer shows `effectivePageLayout` (the style's native margins, 9.5 pt, 1.3, Standard, IBM Plex selected as both fonts) and no Reset.
5. The four margin fields sit at their physical sides of a page diagram in ar and en alike (Right is on the right in both), labelled for a screen reader «الهامش العلوي، سم» etc.
6. Each field commits on blur or Enter, rounds to the server's step and clamps to that side's server bounds (top 0.9–5.0, bottom 1.8–5.0, right and left 0.5–5.0 today); a typed value outside shows «من {min} إلى {max} سم» under that field until the next valid edit. Text size (8–16, 0.5) and line spacing (1.0–2.0, 0.1) behave the same. No bound is hard-coded in the client.
7. The three families show their names in their own faces with the sample line; body and heading are chosen separately.
8. Every change redraws the preview through `POST /v1/issuing/letterhead/preview/pdf` with the unsaved `pageLayout` after the existing debounce; the previous page stays; the updating state shows only past 400 ms (existing LOADER_DELAY_MS / MMotion.loaderDelay).
9. The page-count chip shows when `X-Page-Count` > 1 («صفحتان», «3 صفحات»), and is absent at 1.
10. Save is disabled until the draft differs; Save sends the whole layout with If-Match, closes the drawer, shows «حُفظ», tints the row's new summary once, and fires `brand_page_layout_saved` with the changed `fields`, `page_size`, `heading_scale`, `body_family`, `heading_family`, `from_default`.
11. Cancel discards the draft. ✕, Escape, the overlay and Back close and keep the draft for the session; reopening restores it with Save enabled.
12. Reset shows only when customised; one tap sends `pageLayout: null`, keeps the drawer open on the native values, hides Reset, shows «عاد إلى الافتراضي» with تراجع for 6 s, and fires `brand_page_layout_reset`. Undo re-saves the previous layout and the row returns to its summary.
13. A 409 keeps the draft and shows «حفظ شخص آخر تغييرات قبل قليل.» with Save mine (re-reads the version and saves the draft) and Show saved (replaces the draft with the saved record).
14. A failed preview shows «تعذّر عرض المعاينة.» with Try again; Save still works. A failed save shows «تعذّر الحفظ.» and keeps the draft.
15. A Bookkeeper, or any profile while `importPending`, sees the row and a read-only drawer: values as rows, the preview, «التعديل للمالك فقط», no footer.
16. `brand_page_layout_opened {surface: portal}` fires on each open; below 720 px a tap on the preview opens it full screen and fires `letterhead_preview_opened {source: page_layout}`.
17. At 375 px the drawer fills the screen, the preview stacks above the controls, no horizontal scroll; every target ≥ 44 px; reduced motion: the drawer fades instead of sliding.
18. Strings are ar/en/he keys from §4; `hosted.branding.readOnly` changes to the Owner wording; glossary rows added (`npm run i18n:glossary`).
19. QA: `qa/features/portal/brand.yaml` scenarios in §8 pass and are recorded.

### MUT-2300 phone (mutaba3a-flutter)

1. With `/v1/me` feature `page_layout`, Settings › the profile › Invoicing shows the row «الصفحة والخط» with the same summary rule as the portal, in `InvoicingSetupScreen`'s defaults group and in `FirmInvoicingScreen` (the one editable row there for an owner). Without the feature or on an older server the row is absent.
2. The row opens a screen with a preview strip (first page, upper part) and the controls: page size (segmented), Margins (row → bottom sheet with four sliders at their physical sides), Body font and Heading font (row → sheet with the three families in their own faces; tap selects and closes), Text size and Line spacing (sliders with the value and unit), Heading size (segmented), Reset (last row, only when customised).
3. Slider ranges and steps come from `pageLayoutBounds` (top from 0.9, bottom from 1.8 today); no bound is hard-coded.
4. A change redraws the preview through the letterhead preview endpoint with the unsaved `pageLayout` on slider release / selection; the previous page stays; updating shows only past 400 ms (existing LOADER_DELAY_MS / MMotion.loaderDelay); the strip shows the page-count chip when `X-Page-Count` > 1; a tap opens the PDF full screen (pdfrx) and fires `letterhead_preview_opened {source: page_layout}`.
5. Never customised: native values, IBM Plex selected, no Reset.
6. Save appears only while the draft differs; it PUTs with If-Match, returns to Invoicing, shows «حُفظ», tints the row once, fires `brand_page_layout_saved {surface: phone, …}`.
7. Leaving the screen without saving keeps the draft on the device (per profile); reopening restores it with Save shown. No discard dialog.
8. Reset: one tap, native values, snackbar «عاد إلى الافتراضي» with تراجع (6 s), `brand_page_layout_reset {surface: phone}`; Undo re-saves the previous layout.
9. 409: banner with حفظ تغييراتي / عرض المحفوظ; the draft is kept. Save failure: «تعذّر الحفظ.», draft kept.
10. Offline: «بلا اتصال» on the strip, the last page dimmed, controls still edit, Save disabled; back online the preview redraws and Save enables.
11. Bookkeeper (and import pending): the row opens the screen read-only: values as rows, preview works, «التعديل للمالك فقط», no Save or Reset.
12. `brand_page_layout_opened {surface: phone}` fires on each open; events are in `PhoneEvent` and match mini-crm's `events.json` version.
13. Dynamic Type to the largest size: rows wrap, sliders stay full width, nothing clipped; VoiceOver reads each slider with its side and unit; targets ≥ 44 pt; RTL designed (sheets' sides stay physical).
14. ar/en/he ARB keys from §4.
15. QA: `qa/features/ios/invoicing.yaml` scenarios in §8 pass and are recorded on "QA iPhone".

## 8. Release-QA scenarios

**Portal, `qa/features/portal/brand.yaml`** (mock API `brandAnswer` gains `pageLayoutCustomised`, `effectivePageLayout`, `pageLayoutBounds`; the preview mock answers `X-Page-Count`):

- `page-layout-edit` (MUT-2107): as the owner of a never-customised business, open Branding › Documents › «Page and font» → expect «Default», IBM Plex selected, no Reset. Type Top 0.5 and Enter → expect 0.9 and «From 0.9 to 5 cm». Set Top 4.5, Text size 11, Heading size Formal → expect the preview redrawn with a bigger top gap. Set Line spacing 2.0 → expect «2 pages». Set Line spacing 1.4 → chip gone. Save → expect the drawer closed, «Saved», the row reads `A4 · IBM Plex 11 · Formal`, the PUT carries the layout with If-Match.
- `page-layout-reset` (MUT-2107): as the owner of a customised business, open the drawer, press Reset → expect native values, Reset gone, «Back to default» with Undo, row «Default». Press Undo → expect the row's previous summary. Open again, change Text size, press ✕, reopen → expect the changed value kept and Save enabled; press Cancel → reopen shows the saved value.
- `page-layout-readonly` (MUT-2107): as a Bookkeeper, open the row → expect values as rows, the preview, «Only an owner can edit», no Reset, Cancel or Save.
- `page-layout-conflict` (MUT-2107): as the owner, open the drawer, change Bottom to 3.0; the mock answers 409 on Save → expect «Someone else saved changes just now.» and Bottom still 3.0. Press Save mine → expect «Saved» and the row updated. Repeat with Show saved → expect the saved values in the form.

**Phone, `qa/features/ios/invoicing.yaml`** (QA iPhone; sign-in per the file's existing setup):

- `ios.invoicing.page-layout` (MUT-2300): as the owner of a business, Settings › profile › Invoicing › «الصفحة والخط» → expect «افتراضي», IBM Plex. Open Margins, drag Top to 4.5, Done → expect the strip redrawn with a bigger top gap. Pick Body font Frank Ruhl → sheet closes. Move Text size to 11 → expect Save shown. Tap the strip → full-screen PDF; close. Save → expect back on Invoicing, «حُفظ», row `A4 · Frank Ruhl 11 · قياسي`. Reopen, Reset → «عاد إلى الافتراضي», tap تراجع → row back to the summary. In a Malafat firm (the firm screen) the same row opens and saves.
- `ios.invoicing.page-layout-readonly` (MUT-2300): as a Bookkeeper, open the row → expect values as rows, the preview opens full screen, «التعديل للمالك فقط», no Save or Reset.

## 9. Moments for the moments-designer

1. **Save confirmation**: drawer/screen returns to the row, the row's summary tints once; toast. Candidate: a light success haptic on the phone at the tint frame.
2. **Reset and Undo**: the form's values change to native while the preview redraws; the toast with Undo. Candidate: the values' change as one cross-fade; a soft haptic on Undo.
3. **Preview updating**: the previous page dims after 400 ms (existing LOADER_DELAY_MS / MMotion.loaderDelay) and the new one replaces it. Candidate: a cross-fade between pages (no slide), and the page-count chip's arrival.
4. **409**: the banner's arrival over a kept draft; candidate: warning haptic on the phone, banner slides from the top of the drawer.
5. Margin sliders: candidate selection haptic at each step and at the bound.
No illustration or new icon is needed; existing set icons: `chevron`, `close`, `back`, `check`, `offline`.

## 10. What changed from the A Basel saw (to show him once, together)

1. Default state selects **IBM Plex** (the wireframe showed Assistant), because that is what MTB3A prints today.
2. Per-side minimum margins (top 0.9, bottom 1.8, sides 0.5), from his own answer; the range line names each side's minimum.
3. Read-only shows values as plain rows, not disabled controls.
4. ✕ / Escape / clicking outside keep the draft; only Cancel discards.
5. The phone's Save shows only when there is something to save (it was always visible, disabled).
6. After Save the row's new summary is tinted once.

## 11. Moments (moments-designer)

epic-ops moments-designer, 2026-12-19, on alternative A. **Nothing goes to Claude Design**: no still, no motion asset, no brief folder, no `design` inbox item. Every moment below is a settings edit (MUT-350 minimal tier, not the MUT-626 save-moment exception) and is covered by motion and haptics the product already has. Web has no haptics or sound; the phone uses no sound (the product has none for settings).

| # | Moment | Visual | Haptic / sound (phone) | Wired in |
|---|---|---|---|---|
| 1 | **Save** (commit) | none new. Portal: the row's new summary gets the existing saved-row flash (`saved-flash-fade`, 1.5 s, `--accent-subtle` + 3 px leading rail, held tint under reduced motion; `src/lib/savedFlashStore.ts`, `src/index.css` §MUT-81) on the settings row; toast «حُفظ». Phone: wrap the row in the existing `RowFlash` (`screens/invoicing/document_history_widgets.dart`, 1.5 s, 150 ms tint under Reduce Motion); snackbar «حُفظ». | `HapticFeedback.mediumImpact()`, the settings-save convention (`savedHaptic()` in `client_books/client_key_info.dart`, `tax_identity_section.dart` save). Fire on the frame `RowFlash` starts on the Invoicing row, not when the PUT answers. Silent mode: haptic still fires (system rule). | MUT-2107 (flash), MUT-2300 (flash + haptic) |
| 2 | **Reset / Undo** | none: the fields change value in place (no cross-fade of the form; nothing moves while a person decides). The preview redraws with moment 3. Toast/snackbar with تراجع as specified. | `HapticFeedback.lightImpact()` when the reset PUT succeeds and again when Undo's re-save succeeds (the precedent: `repeat_sheet.dart` secondary commit + snackbar). Nothing on the taps themselves. | MUT-2300 (haptic); MUT-2107 visual only |
| 3 | **Preview updating + page-count chip** | none new. Use the existing loader delay token, **not a new 400 ms (existing LOADER_DELAY_MS / MMotion.loaderDelay)**: `LOADER_DELAY_MS` (400, `components/brand/BrandLoader.tsx`) / `MMotion.loaderDelay` (400 ms). Portal: the existing `.hp-pdf[data-stale]` dim (0.55) with that delay before it shows; the new page fades in with the existing `content-enter` keyframes (`--duration-fade` 150 ms, `--ease-spring`; 0 ms under reduced motion). No slide. Phone: `AnimatedSwitcher` with `MMotion.loaderFade` (150 ms, `Curves.easeOut`), plain swap under Reduce Motion. The chip appears with the same fade, no scale or bounce. | none (a wait is not a commit). | MUT-2107, MUT-2300 |
| 4 | **409 banner** (and save failed) | none new: the banner appears with the same `content-enter` fade (portal) / `MMotion.loaderFade` (phone). **No slide from the top** (dropped from §9: the person must read it and decide). Draft untouched. | `HapticFeedback.heavyImpact()`, the existing save-error convention (`tax_identity_section.dart` Err branch), on the frame the banner shows. Same for «تعذّر الحفظ.». Nothing for offline (it is a state, not an event). | MUT-2300 (haptic), both (fade) |
| 5 | **Margin / text-size / line-spacing sliders** | none (stock Material `Slider`, as `repeat_sheet.dart`). | No haptic per step (0.1 cm steps would be 40+ ticks a drag; the product's one slider has none). `HapticFeedback.selectionClick()` once when the thumb reaches a server bound (min or max from `pageLayoutBounds`), and not again until it leaves it. Segmented controls and font picks: `selectionClick()` per change, the existing convention. | MUT-2300 |

Icons verified against both repos' sets: `chevron`, `close`, `back`, `check`, `offline` (and `undo`, if the toast ever shows one) exist in Flutter `assets/icons/source/` and the portal's `src/components/icons/generated/` (`ChevronIcon`, `CloseIcon`, `BackIcon`, `CheckIcon`, `OfflineIcon`, `UndoIcon`). No icon or illustration gap.

Builders: put the haptic rows above into MUT-2300's acceptance criteria (event, frame, Reduce Motion = same haptic, visual swaps to a fade or held tint); MUT-2107 gets the delay-token and no-slide notes.
