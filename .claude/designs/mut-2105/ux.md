# MUT-2105 UX: Page and font

epic-ops ux-architect, 2026-12-19. Sources: `shape.md` (scope and decisions), `research.md` (similar apps), code survey (mini-crm `BrandSection.tsx`, `BrandPanels.tsx` `DocumentsPanel`, `LetterheadPreview.tsx`, `schema.d.ts` `BrandPageLayout`; mutaba3a-flutter `invoicing_setup_screen.dart` `_DefaultsStep`, `firm_invoicing_screen.dart`), `docs/i18n/glossary.md`, `DESIGN.md`, MColors. Wireframes: `wireframes.html` (A, B and C; **A recommended**).

## 1. Information architecture

| Object | ar | he | en | Notes |
|---|---|---|---|---|
| The setting group | الصفحة والخط | עמוד וגופן | Page and font | One name everywhere: portal row or section, phone row and screen, analytics `page_layout`. |
| Page size | حجم الصفحة | גודל עמוד | Page size | A4 · Letter (Latin in every language, as printers show them). |
| Margins | الهوامش | שוליים | Margins | Four sides named by their **place on the paper**: أعلى · أسفل · يمين · يسار / עליון · תחתון · ימין · שמאל / Top · Bottom · Right · Left. Never start/end: the paper doesn't mirror. |
| Body font | خط النص | גופן הטקסט | Body font | One of three families. |
| Heading font | خط العناوين | גופן הכותרות | Heading font | Same three families. |
| Text size | حجم الخط | גודל גופן | Text size | 8–16 pt, step 0.5. Shown as the number and `pt`. |
| Line spacing | تباعد الأسطر | מרווח שורות | Line spacing | 1.0–2.0, step 0.1. |
| Heading size | حجم العناوين | גודל כותרות | Heading size | مدمج · قياسي · رسمي / קומפקטי · רגיל · רשמי / Compact · Standard · Formal. |
| Default | افتراضي | ברירת מחדל | Default | The summary value while the layout was never customised. |

**Font families** are labelled by their Latin/Hebrew face's name, in Latin in every language (like "Malafat"), each drawn in its own face with one sample line «متابعة · מעקב · Invoice 1,250»: **Assistant** (Assistant + Thmanyah Sans), **Frank Ruhl** (Frank Ruhl + Thmanyah Serif), **IBM Plex** (IBM Plex + Thmanyah Sans). Words like «عصري / بسيط» are taken by the letterhead styles, so a descriptive name would collide.

**Where it lives**
- **Portal**: profile settings › Branding (الهوية التجارية) › Documents tab (`?tab=documents`). Recommended A: one row in the Documents form, «الصفحة والخط ›» with its summary («افتراضي», or «A4 · Frank Ruhl 11 · رسمي»), opens a wide drawer by URL key `?pageLayout=1` (drawer-first, so the editor is an address and Back closes it).
- **Phone**: Settings › the profile › Invoicing (الفوترة): a row «الصفحة والخط» with the same summary, in `InvoicingSetupScreen`'s defaults group for a non-firm business and in `FirmInvoicingScreen` for a Malafat firm (the one editable row there for an owner; see open question Q2). The row opens a pushed screen with its own preview.
- **Entry points** (principle 1, starts where they already are): the Documents tab (setup); the issued-document view's preview on the portal and the phone draft pane are *not* entry points in v1 (no "adjust layout" link there; the moment a person sees a bad print is there, so it's a candidate for later, Q5).
- **Links**: the editor's preview is the letterhead preview (same endpoint, same sample switcher Tax invoice · Receipt · Payment request) with the unsaved layout added.

## 2. Journey

1. **First time (Rana, a freelancer in Nazareth, Arabic documents)**: issues her first tax invoice on the phone, shares the PDF to herself on WhatsApp, thinks the text is small. On the portal that evening: Branding › Documents › Page and font. Text size 9.5 → 10.5, the preview redraws, still one page. Save. Next invoice prints larger. She never opens it again.
2. **Letterhead paper (Sader, a Malafat law firm)**: the layout came in by the operator import (top 4.5 cm, Frank Ruhl 11, Formal). The office manager prints on the firm's printed paper; the header overlaps by a few mm. Owner opens Page and font on the portal, Top 4.5 → 5.0, sees the gap grow in the preview, saves. On the phone in court the next day he opens the row to check, sees the same values (Bookkeeper sees them read-only).
3. **Second page**: an invoice with many lines runs to two pages; preview shows «صفحتان». Line spacing 1.4 → 1.2 and Compact headings: chip disappears. Save.
4. **The hundredth time**: nobody comes back; the row's summary is the whole memory of what is set. Reset (with Undo) is the way back.

## 3. Flows (recommended A; B and C differ only where noted)

**F1 Edit on the portal (owner)**
1. Documents tab › row «الصفحة والخط · افتراضي ›» (press feedback). Drawer springs in from the inline end (DESIGN.md drawer), URL gains `pageLayout=1`. Event `brand_page_layout_opened {surface: portal}`.
2. Drawer body, two columns at ≥ 760 px: **preview** (start side, the server PDF via pdf.js, sample switcher, page-count chip only when > 1 page) and **controls** (page size; the margins as a page diagram with four number fields at their physical sides; body font; heading font; text size; line spacing; heading size).
3. Each change updates the draft at once; the preview redraws after the existing debounce (`PREVIEW_DEBOUNCE_MS`) and keeps the previous page under a quiet updating state (`keepPrevious`). Number fields commit on blur or Enter, clamp to the bounds and show the range under the field only when a typed value was outside it.
4. Footer: start: **Reset** (text button, only when the saved layout is customised); end: **Cancel**, **Save** (disabled until the draft differs).
5. Save → `PUT /v1/business-brand` with the whole `pageLayout`, If-Match version. Success: drawer closes back to the row (same path back), toast «حُفظ», row summary updates. Event `brand_page_layout_saved`.
6. Cancel, ✕, Escape, overlay, Back: close and drop the draft (no confirm; nothing was saved, nothing is lost that exists anywhere).

**F2 Reset** (portal drawer footer; phone end of list): one tap, no confirm → `PUT` with `pageLayout: null`. The form shows the default values, toast «عاد إلى الافتراضي» with **تراجع / Undo** for 6 s (Undo re-saves the previous layout with the new version). Event `brand_page_layout_reset`. Undo instead of "are you sure?" (principle 3; Apple *Agency*: forgiveness).

**F3 Phone (owner)**: Invoicing › row «الصفحة والخط» → pushed screen. Top: preview strip (the first page's upper part, where top margin and heading live), tap → full-screen PDF (pdfrx; event `letterhead_preview_opened {source: page_layout}`). Below: Page size (segmented), Margins row → bottom sheet (page diagram, four sliders with value), Body font / Heading font rows → bottom sheet listing the three families in their own faces (the reminders-settings enum-sheet pattern), Text size and Line spacing (sliders, value at the end, preview redraws on release), Heading size (segmented), Reset (text row, last). Save pinned at the bottom while the draft differs. Back with a draft: the draft is kept on the device and restored next time the screen opens (survives interruptions, no "discard?" dialog).

**F4 Bookkeeper**: same row and summary; the editor opens read-only: values as plain text, preview works, no Reset or Save, one line «التعديل للمالك فقط». Portal: the drawer has no footer (DESIGN.md `readOnly` drawer).

**F5 Someone else saved (409 VERSION_MISMATCH)**: the draft stays. Banner in the drawer / screen: «حفظ شخص آخر تغييرات قبل قليل.» with **حفظ تغييراتي** (re-reads the version and saves the draft) and **عرض المحفوظ** (replaces the draft with the saved record). Recommended over the existing invoicing pattern ("reloaded, save again"), which throws away nine fields of work.

**F6 Phone offline**: a quiet «بلا اتصال» at the top of the preview strip; the preview keeps the last page it drew, dimmed; controls still edit the draft; Save is disabled; the draft is kept on the device. When the connection is back the preview redraws and Save enables. No queued save (a layout save can conflict; a person should see the preview before it applies).

**F7 Preview failed** (5xx, timeout): the preview area says «تعذّر عرض المعاينة.» + **إعادة المحاولة**; controls and Save keep working (the PDF is a check, not a gate).

**F8 Flag off** (`page_layout` not in `/v1/me` features): no row, no drawer (the `pageLayout` URL key is dropped), no phone row. The renderer prints today's look.

**F9 Import pending** (`importPending`): the existing Branding banner; the row opens the editor read-only like F4.

## 4. State inventory

| Screen | States and what each shows |
|---|---|
| Documents tab row (portal) / Invoicing row (phone) | default («افتراضي») · customised (summary `A4 · Frank Ruhl 11 · رسمي`) · flag off (absent) · loading (row skeleton with the tab) |
| Editor (drawer / phone screen) | loading (controls skeleton, preview placeholder) · default values shown, Reset hidden · customised, Reset shown · dirty (Save on) · saving (Save busy, label kept) · saved (closes / toast) · 409 banner · save failed (field-less error banner + Save again) · 422 field out of range (field error) · read-only (Bookkeeper, import pending) · offline (phone) |
| Preview | drawing (first time: placeholder page) · updating (previous page, dimmed 20%, small spinner on the card corner) · one page · more pages (chip «صفحتان» / «3 صفحات») · failed (message + retry) · offline (last page, dimmed, «بلا اتصال») · full screen (phone, narrow portal) |
| Margins sheet (phone) | four sliders at their sides · value at a bound (slider stops; no message) · Done |
| Font sheet (phone) | three families, selected one ticked ([check] from the set) |
| Toasts | saved · reset with Undo · undo done («حُفظ») |

## 5. Copy deck (ar first, then he, en)

| Key | ar | he | en |
|---|---|---|---|
| title | الصفحة والخط | עמוד וגופן | Page and font |
| pageSize | حجم الصفحة | גודל עמוד | Page size |
| a4 / letter | A4 / Letter | A4 / Letter | A4 / Letter |
| margins | الهوامش | שוליים | Margins |
| top · bottom · right · left | أعلى · أسفل · يمين · يسار | עליון · תחתון · ימין · שמאל | Top · Bottom · Right · Left |
| cm | سم | ס״מ | cm |
| marginRange | من 0.5 إلى 5 سم | בין 0.5 ל-5 ס״מ | From 0.5 to 5 cm |
| bodyFont | خط النص | גופן הטקסט | Body font |
| headingFont | خط العناوين | גופן הכותרות | Heading font |
| fontSample | متابعة · מעקב · Invoice 1,250 | (same) | (same) |
| textSize | حجم الخط | גודל גופן | Text size |
| sizeRange | من 8 إلى 16 | בין 8 ל-16 | From 8 to 16 |
| lineSpacing | تباعد الأسطر | מרווח שורות | Line spacing |
| spacingRange | من 1.0 إلى 2.0 | בין 1.0 ל-2.0 | From 1.0 to 2.0 |
| headingSize | حجم العناوين | גודל כותרות | Heading size |
| COMPACT · STANDARD · FORMAL | مدمج · قياسي · رسمي | קומפקטי · רגיל · רשמי | Compact · Standard · Formal |
| default | افتراضي | ברירת מחדל | Default |
| reset | إعادة الضبط | איפוס | Reset |
| resetDone | عاد إلى الافتراضي | חזר לברירת המחדל | Back to default |
| undo | تراجع | ביטול | Undo |
| save · saved · cancel | حفظ · حُفظ · إلغاء | שמירה · נשמר · ביטול | Save · Saved · Cancel |
| readOnly | التعديل للمالك فقط | רק בעלים יכולים לערוך | Only an owner can edit |
| conflict | حفظ شخص آخر تغييرات قبل قليل. | מישהו אחר שמר שינויים הרגע. | Someone else saved changes just now. |
| keepMine · showSaved | حفظ تغييراتي · عرض المحفوظ | לשמור את שלי · להציג את השמור | Save mine · Show saved |
| saveFailed | تعذّر الحفظ. | השמירה נכשלה. | Couldn't save. |
| previewFailed | تعذّر عرض المعاينة. | לא ניתן להציג תצוגה מקדימה. | Couldn't show the preview. |
| retry | إعادة المحاولة | ניסיון חוזר | Try again |
| offline | بلا اتصال | אין חיבור | Offline |
| pages (n>1) | صفحتان · {n} صفحات | {n} עמודים | {n} pages |
| sample (existing) | فاتورة ضريبية · إيصال · طلب دفع | (existing keys) | (existing keys) |

Notes: no line says that issued documents keep their layout (minimal-copy rule). The existing portal string `hosted.branding.readOnly` says «التعديل للشريك فقط / Only a partner can edit»; glossary G15 makes the role **مالك / Owner** («شريك» is co-owner). The new key uses the glossary word; the old key should follow (Q6). Hebrew is a proposal until the copy pass (MUT-689 lawyer review applies only to store/landing).

## 6. API from the caller's side

- `GET /v1/business-brand` → `{ version, …, pageLayout: BrandPageLayout, pageLayoutCustomised: boolean, effectivePageLayout: BrandPageLayout }`. `effectivePageLayout` = what MTB3A prints today for the saved style when not customised (each style's own margins and sizes), so the editor shows **real numbers** in the default state instead of Malafat's defaults that MTB3A doesn't print. Field names are the planner's; the need (the default state must show what actually prints) is the UX requirement.
- `PUT /v1/business-brand` `{ pageLayout: {pageSize, marginTop, marginBottom, marginLeft, marginRight, bodyFont, headingFont, baseFontSize, lineHeight, headingScale} }`, `If-Match: <version>` → 200 the record (new version, `pageLayoutCustomised: true`). Errors: `409 VERSION_MISMATCH` (F5), `403 READ_ONLY_PROFILE` (F4, shouldn't be reachable from the UI), `409 BRAND_IMPORT_PENDING` (F9), `422 PAGE_LAYOUT_INVALID {field, min, max}` (field error), `404`/refused while the flag is off.
- Reset: `PUT` `{ pageLayout: null }` (null clears, as the endpoint's other fields) → record back to Malafat's defaults, `pageLayoutCustomised: false`. Undo = a `PUT` of the previous layout with the new version.
- Live preview: `POST /v1/issuing/letterhead/preview/pdf` with today's body plus optional `pageLayout` (unsaved; absent = the saved one, `null` = the default) → `application/pdf`; the page count is read from the PDF (pdf.js / pdfrx). Same code as the issued PDF, so the preview is the print (research: Qoyod's own guide warns their designer preview and print differ).
- Phone: the same calls; the draft lives in the screen's state and on the device (keyed by profile) until saved or reset.

## 7. Analytics, mapped to moments

| Event | Moment |
|---|---|
| `brand_page_layout_opened {surface: portal\|phone}` | A: the drawer opens (also by URL) / the phone screen opens. B: the portal section is scrolled into view the first time per visit (weak, a cost of B). C: "Adjust" opens or a preset is chosen. |
| `brand_page_layout_saved {surface, fields[], page_size, heading_scale, font_family, from_default}` | Save succeeds (not on 409). `fields` = changed keys; `font_family` = body family; `from_default` = was not customised before this save. Undo of a reset does not count as saved (it's part of the reset). |
| `brand_page_layout_reset {surface}` | Reset succeeds on the server. An Undo afterwards sends nothing new (a later analysis can see reset followed by no save within the session). |
| `letterhead_preview_opened {source: page_layout}` | The preview opens full screen from the editor (phone, or the portal under 720 px). |

## 8. The three alternatives

**A. A focused drawer (recommended).** A row in the Documents tab opens a wide drawer: preview beside the controls, Reset, Cancel, Save. Phone: a row opens its own screen with a preview strip on top, rows opening sheets.
- Best at: one place, one scope. Reset and Cancel plainly mean "this layout"; the open event is a clear moment; the Documents tab doesn't get longer for a setting set once.
- Costs: a second preview over the tab's own one; a new drawer use (preview beside a form) that DESIGN.md's "wide drawer only for a review beside an original" rule must widen; one extra click.
- Learns from: Green Invoice/Morning (sample document beside the form), Stripe (page size as a two-choice control), Wafeq (separate heading and text size).
- Apple principles: **Simplicity** (common path first, the rare setting one level deeper), **Spatial consistency** (drawer and screen return to the row that opened them), **Grouping & mapping** (margin fields at their sides of a page), **Agency** (Undo for Reset, Cancel always), **Response** (the draft and the field react at once; the PDF follows).

**B. In place, one preview.** The controls are a group inside the Documents tab, under the letterhead, sharing the tab's existing preview and its one Save. Phone: the group sits inside the Invoicing defaults screen; a Preview button opens the PDF.
- Best at: letterhead and page judged together on one page; no new surface; fewest clicks.
- Costs: the tab becomes long (style, colour, signature, signer, stamp, footer, disclaimer, then nine controls); one Save covers two records (letterhead on the issuer, layout on the brand) so a 409 is harder to explain; Reset sits among unrelated fields; on the phone the preview isn't live; the open event is weak.
- Learns from: Qoyod (global print settings in one settings page), Zoho Inventory (four margins in the invoice settings).
- Apple principles: **Familiarity** (it's where the letterhead already is), but it fails **Simplicity — not minimalism** ("burying everything in one place looks minimal but isn't simple").

**C. Start from the outcome.** Four presets drawn as real page thumbnails: Default, Letterhead paper (top 5 cm), Larger text (11 pt, 1.5), One page (8.5 pt, 1.15, 1 cm margins); "Adjust" opens the same nine controls. Phone: a carousel of the four thumbnails, Adjust below.
- Best at: the four jobs in `shape.md` become four taps; nobody needs to know what a point or a cm is.
- Costs: the preset values are product decisions nobody has made (a letterhead's printed header height differs per firm, so "Letterhead paper" almost always needs Adjust anyway); a "Custom" state after any adjustment; four more server renders for thumbnails; the Shape puts the letterhead preset in Later. Adds scope.
- Learns from: Wafeq/Qoyod ready-made templates, Zoho's template gallery.
- Apple principles: **Purpose** and **Simplicity** (decisions removed), but **Familiarity** suffers (a preset that silently changes several numbers) and **Responsibility** (a preset can push invoices to a second page without the person choosing a number).

**Recommendation: A.** It is the ticket's shape (MUT-2107: drawer, live preview, reset), it keeps the Documents tab as it is, it gives Reset and Cancel one meaning, and the phone mirrors it as one screen. The letterhead-paper preset stays Later as the Shape says: in A the Top field is the shortcut, because no preset value fits every printed header.

## 9. Decisions

- **Physical side names, not start/end** (research; Grouping & mapping): the page diagram puts each field where the margin is on paper, in both directions.
- **Numbers on the portal, sliders on the phone** (Flexibility: desktop = precise pointer and keyboard; phone = touch). Sliders also avoid a stepper's minus glyph: the set has `add` but no `minus` icon.
- **No confirm on Reset or Cancel; Undo on Reset** (Agency; principle 3).
- **No queued offline save** (Responsibility: a layout should be seen before it applies).
- **Default state shows real numbers** (Familiarity: what you see is what prints).
- **Page-count chip only when more than one page** (Calm; quiet success, loud only for the real problem from the Risks section).
- **No letterhead preset in v1** (Shape: Later).

## 10. Placeholders (for the moments-designer)

- `[D? icon: page-layout]` the phone row and the portal row, **only if** those lists carry icons (today's Invoicing rows on the phone use none in the defaults step; leave the slot out otherwise). Needs a new icon from Claude Design: "needs page-layout icon". Not `file`, not `settings`.
- `[D? icon: font]` none planned; family names in their own face carry the meaning.
- Existing set icons used as-is: `chevron` (row), `close` (drawer ✕), `back` (phone), `check` (selected family), `undo` is **not** used (Undo is a text action in the toast), `offline` (phone offline pill), `refresh` not used (Try again is text).
- Motion: drawer and sheet are the existing springs; the preview's "updating" state is a dim, not an animation. Nothing for Claude Design unless the moments-designer finds a moment.

## 11. Open product questions (recommended answer first)

1. **Pick A, B or C** (A recommended). Epic Inbox `pick`.
2. **Malafat firm owner on the phone**: the firm's other Branding rows are read-only on the phone (`FirmInvoicingScreen`, "Complete in MTB3A"); Basel's parity rule says the owner edits Page and font on the phone. *Recommended: yes, editable for the owner in the firm screen too*, the one editable row there.
3. **Fonts**: in an Arabic-only document **Assistant** and **IBM Plex** look the same (both use Thmanyah Sans for Arabic); they differ only in Latin, Hebrew and digits. *Recommended: keep three* (Hebrew and English documents differ) and accept that Arabic users see two near-identical choices; the alternative is to hide IBM Plex when the profile's document languages are Arabic only.
4. **Today's default font** for the "never customised" state: which family does MTB3A print today for each style? The editor shows it as the selected family; if today's face isn't one of the three, the default state shows no family selected. Planner to confirm from the renderer.
5. **Later entry point**: a "Page and font" link from the document preview (portal issued-document view, phone draft pane), the moment a person sees a bad print. *Recommended: Later*, not v1.
6. **Read-only line wording**: existing «التعديل للشريك فقط / Only a partner can edit» vs glossary G15 «مالك / Owner». *Recommended: «التعديل للمالك فقط»* for the new key and the existing one.
