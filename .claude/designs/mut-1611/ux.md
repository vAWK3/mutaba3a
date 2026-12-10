# MUT-1611 UX: issued documents that look professional

2026-12-10, epic-ops ux-architect. Inputs: `research.md`, `spike.md` (13 gaps), `competitors.md`, the PDF code at mac-main e6614ea1a, MUT-640 and MUT-646 briefs, DESIGN.md, memory rules. Wireframes: `wireframes.html` in this folder (one page; toggles for alternative, style, document type, document language, view, logo, signature image, sign-by-hand line, colour, greyscale print, portal language, setup state, theme).

**Recommendation: B, "Colour band".** Reasons are under Decisions (D1).

---

## 1. The three directions

Each direction defines all three styles (keys `PROFESSIONAL`, `MODERN`, `MINIMAL` stay). Inside a direction the three styles differ in structure, not only in typeface.

| | A · Quiet accent | **B · Colour band (recommended)** | C · Brand-led cards |
|---|---|---|---|
| Thesis | Colour only where the eye should land: one rule, the table header, the total. | Each style owns a solid band somewhere (footer, full header, details footer), so the document reads as finished from across the room, or as a WhatsApp thumbnail. | The logo and accent drive a side rail and rounded panels; the content reads as cards. |
| Professional | Letterhead (business at start, logo at end), 2.5pt accent rule, serif title + number, tinted table header, rule above the total. | Letterhead with the business name in the accent, an 8pt full-bleed top band, tinted header, tinted total panel, **solid footer band** with registration details in white. | 9pt full-height **side rail** at the start edge, letterhead, parties and meta in outlined cards. |
| Modern | Big title with a **figures strip** (date, due, allocation, total) between accent lines, solid table header, zebra rows, solid total panel. | **Full-width header band** (~110pt) with title + number and tag in white, business name under it, logo on a white plate. Tinted figures strip, solid table header, tinted zebra, solid total panel, tinted footer band. | Logo + title row, three **rounded tinted cards** (from, to, meta), rounded solid table header, total card. |
| Minimal | Generous margins (56pt), one short accent line above a 16pt title, table header underlined in accent, total in accent text. | Airy page, 5pt top band, tinted header row, tinted total; **all business details in a solid footer band** (fixes gap 9: the details are complete, just moved). | Centred logo and business block, rounded outline cards, accent column titles, outlined total. |
| Best at | Printing cheaply, calm; smallest build, closest to today. | Looking finished at first glance on a phone; three styles clearly different; the strongest answer to "basic". | Feeling like a modern app; strong brand presence for studios. |
| Costs | May still read "plain" as a thumbnail (the complaint itself); Professional and Minimal stay close. | More ink in print (bands go dark grey in greyscale; all presets ≥7:1 against white, so white text stays legible). Logo sits on a white plate in the band. Full-bleed bands need pdfmake's page `background` layer (new technique, low risk). | Rounded panels and a full-height rail need canvas-behind-content (new technique, the riskiest in RTL); cards repeat poorly across pages; the most build. |
| Learns from | Stripe (brand colour on rules and total, registration footer). | FreshBooks (Simple / Modern banner / Classic, one accent with presets), Stripe (footer block for registration details). | Zoho (header/footer colour, signature with a name), Morning (signature image). |

Every direction shares the same information hierarchy (section 5), the same signature area (section 6) and the same colour presets (section 7). Only the visual treatment changes.

---

## 2. Information architecture

### Objects and names

| Object | ar (draft, for arabic-copy-pass) | he | en | Notes |
|---|---|---|---|---|
| Document design (the setup step) | تصميم المستند | עיצוב המסמך | Document design | Replaces the step label "Logo" (wire key `logo` stays) |
| Style | النمط | סגנון | Style | Existing key `defaults.style` |
| Professional / Modern / Minimal | احترافي / عصري / بسيط | מקצועי / מודרני / מינימלי | Professional / Modern / Minimal | Existing strings |
| Colour (accent) | اللون | צבע | Colour | Replaces "Ink" (`لون الحبر` / `צבע הדיו`) |
| Preset names | أزرق، رمادي داكن، أخضر، بنفسجي، خمري، نحاسي | כחול, גרפיט, ירוק, סגול, בורדו, נחושת | Blue, Graphite, Green, Violet, Wine, Copper | Shown as the swatch's accessible name and next to the group title |
| Logo | الشعار | לוגו | Logo | Existing |
| Signature (group) | التوقيع | חתימה | Signature | |
| Signature image | صورة التوقيع | תמונת חתימה | Signature image | Optional |
| Signer name | اسم الموقِّع | שם החותם | Signer name | Prints under the image |
| Line to sign by hand | سطر للتوقيع باليد | שורה לחתימה ידנית | Line to sign by hand | Switch |
| Digital-signature mark (on paper) | موقّع رقميًا | נחתם דיגיטלית | Digitally signed | Always printed; not a setting |
| Document language | لغة المستند | שפת המסמך | Document language | Existing |
| Preview | معاينة | תצוגה מקדימה | Preview | Phone only (desktop shows it all the time) |

### Where it lives

- **Portal, You › Profiles › Invoicing** (`/p/:id/you/invoicing`), step 2 of 5, renamed "Document design". It holds style, colour, logo, signature image + signer name, the sign-by-hand switch and the document language.
- Step 3 ("Style and defaults") becomes **"Defaults"** (الإعدادات الافتراضية / ברירות מחדל): prices include VAT, payment terms, bank details, footer note, the offer to email after issuing. Style and ink move out of it.
- The HTML letterhead map (`Letterhead.tsx`, an HTML sketch) gives way to the **real PDF preview** on this step (research point 4). The setup map on the other steps can stay a step list; the paper sketch is dropped so there is one picture of the document, and it is the true one.
- **Phone** = the portal at phone width only (not Flutter). The Flutter app keeps issuing in the saved style; no design screen there in this epic.

### Entry points

1. First setup: the setup flow reaches step 2 after business details.
2. Later: You › Profiles › Invoicing › Document design (the step list makes every step reachable).
3. From a document's PDF view (MUT-1584 viewer) there is no "change design" link; an issued document keeps its own style, so a link there would suggest it could change. (Decision D6.)

---

## 3. Flows

**F1 First setup (desktop).** Step 2 opens with the style default (Professional), its default colour (Blue), no logo, no signature image, sign-by-hand off, document language from the profile (he). The preview shows a sample tax invoice with the business's real details from step 1 and invented lines. The person taps a style card, the preview re-renders; taps a colour, re-renders; chooses a logo file, sees the upload progress on the logo plate, then the preview with the logo. Save. Progress shows step 2 done. Nothing else is asked.

**F2 Change style later.** Open step 2; the current saved settings show. Change style; the save bar shows "Unsaved changes" with Discard and Save. Save. Documents issued from now print in the new style; documents already issued keep theirs (snapshot). No copy says so (D6).

**F3 Upload a signature image.** Signature › "Signature image" › file picker (PNG or JPEG, up to 256 KB, same checks as the logo; a transparent PNG prints best). While uploading, the plate shows progress. After upload, the signer-name field appears, prefilled with the account holder's name, editable. Preview shows image + name above the hand line area.

**F4 Turn the sign-by-hand line on.** One switch; the preview adds the line labelled «التوقيع» / «חתימה» at the end side of the signature row. Off removes it with no gap.

**F5 Preview error.** The preview area shows «تعذّر عرض المعاينة» and «إعادة المحاولة». Controls keep working and Save still saves (the preview is a view, not a gate). Retry re-requests.

**F6 Phone width.** Same step, stacked: preview card (thumbnail + "Preview · Modern · Green · Tax invoice") at the top; tap opens the preview full screen as a sheet from the card (close top-start, Escape/back closes, swipe down closes). The sample-type switch is inside the sheet. Style cards stay as three thumbnails in one row. The save bar floats at the bottom over content (glass).

**F7 Edges.**
- No logo: the layout closes up (logo column removed, no empty box) in every style; in B-Modern the band keeps only the title.
- Leaving with unsaved changes: the portal's existing unsaved-changes guard on drawers/forms applies (no new dialog). Undo = Discard.
- Accountant (read-only grant): sees the step and the preview, controls disabled, no save bar.
- Offline: Save fails with the portal's standard banner; choices stay on screen.
- A file that isn't PNG/JPEG or is over 256 KB: inline field error (existing logo strings).
- Two tabs: If-Match on `PUT /v1/issuer/defaults` already returns a conflict; the existing conflict banner applies.

---

## 4. State inventory

### Document design step, desktop

| State | Controls | Preview | Save bar |
|---|---|---|---|
| Ready (saved) | Saved values | Rendered PDF page 1, sample type switch, "Page 1 of N" | Save disabled |
| No logo yet | Empty dashed plate + "Choose a file" | Layout without logo | as is |
| Uploading (logo or signature) | Plate with progress bar, "Uploading…" | Last render stays | as is |
| Preview loading (first load only) | Live | Paper-sized blank with the bloom loader (existing Mark loader) | as is |
| Re-render after a change | Live | Last render stays visible until the new one swaps in (no flash; loader only if >400 ms) | Unsaved |
| Preview error | Live | Error message + Retry in the paper's place | unchanged |
| Unsaved change | Live | New render | "Unsaved changes" chip (butter pair), Discard, Save (primary) |
| Saving | Disabled | as is | Save shows progress |
| Saved | Live | as is | Bar returns to rest (quiet; no toast) |
| Read-only (accountant) | Disabled | Rendered | Hidden |

### Phone width
Same states; the preview card thumbnail shows loading (loader) and error (one line in rose under the card's meta). Full-screen sheet: rendered, loading, error with Retry.

### Document (PDF) states
Tax invoice, receipt (cheque row), payment request (framed notice), with/without logo, signature image on/off, sign-by-hand on/off, one page or more (running header, repeating table header, totals + transfer + notes + signature only on the last page), original/copy/draft tag, draft watermark, a credit note (same layout as a tax invoice, original number in the meta).

---

## 5. Document information hierarchy (every style, every direction)

Order, top to bottom (start = right in he/ar):

1. **Heading block**: document title and number together, one line («חשבונית מס 1042»), the original/copy/draft tag beside it. On ar/en documents, the Hebrew legal title as a second, smaller line (D-PDF1). Required.
2. **Business (from)**: name; dealer type + VAT id; address; phone · email · website; logo. Name, dealer type and id required; the rest only when filled. In B-Minimal the full set lives in the footer band and the header carries the name only.
3. **Payment request notice**: framed line under the heading (MUT-662). Payment requests only.
4. **Customer (to)**: name; «לידי / لعناية / Attn» contact line (MUT-1621); ID; address. Name required; rest when filled.
5. **Meta**: date (required), due date (tax invoice, payment request), allocation number (tax invoice, when present), the original it refers to (receipt, credit note).
6. **Lines table**: # · description · qty · unit price · amount; filled header; number columns have header and values aligned to the same (end) edge (gap 3); amounts bare under "סה״כ (₪)". Receipt: the payment table instead: method · cheque no. · bank · branch · account · payable on · amount (MUT-1443 row shape; cash/transfer/card print the columns they have).
7. **Totals panel** at the end side: before VAT, VAT 18%, grand total emphasised with its currency (₪ after the number in he/ar). "Prices include VAT" line when it applies.
8. **Transfer panel** (tax invoice, payment request; MUT-1607): bank (12), branch, account, holder, IBAN, each value directly under its own label, one unbreakable block (gap 4).
9. **Notes** (when filled).
10. **Signature row** (unbreakable, last page): digital-signature mark at the start; signature image + signer name; line to sign by hand at the end.
11. **Footer** (every page): registration line (name · id · address · phone · email · web, as filled) at the start; "Issued with MTB3A · page x of y" at the end.

**Empty rules:** an empty optional field prints nothing and leaves no gap: no label without a value, no empty box, no empty column. A panel with no rows is not drawn. The logo column disappears without a logo.

**Long documents:** page 2+ gets a compact running header (business name, title + number, "continued"), the table header repeats (`headerRows: 1`), totals/transfer/notes/signature stay together on the last page.

---

## 6. Signature area

- **(a) Digital-signature mark**, always printed on issued documents: «נחתם דיגיטלית · 08/12/2026» / «موقّع رقميًا · 08/12/2026» / "Digitally signed · 08/12/2026", second line from the existing `signedOnBehalf` label ("MTB3A on behalf of <business>"). The date is the signing date. A 2pt accent bar on its start side; no icon (none in our set; if Basel wants one it is a Claude Design order: `[D? icon: digital-signature seal]`). It reflects the PAdES signature already applied (MUT-641), it does not replace it.
  - **Drafts and the setup preview are not signed**, so the mark there reads «מסמך טיוטה · לא נחתם» / «مسودة · غير موقّعة» / "Draft · not signed" in the same place (D9).
- **(b) Signature image** (letterhead setting, optional): fit 120×40pt, signer name under it.
- **(c) Line to sign by hand** (letterhead setting, optional): a 150pt line with «חתימה» / «التوقيع» / "Signature" under it; in C the line is a small box (room for a stamp).
- Placement: one row, each piece in its own fixed-width column (D-PDF5 safe), at the end of the content on the last page. It flows after notes; it is not pinned to the page bottom (pdfmake can't pin content without a footer-height cost on every page).

---

## 7. Colour

- Six presets, one per profile: **Blue `#1B3A8C`** (the old BLUE ink, unchanged), **Graphite `#2E3138`** (replaces BLACK), Green `#0F5C55`, Violet `#5E439E`, Wine `#8A2340`, Copper `#8A4A12`. Each has a fixed light tint (`#E8ECF5`, `#ECEDEF`, `#E4EFED`, `#EFEBF7`, `#F5E8EC`, `#F5ECE3`) for panels and zebra rows: solid hex values, no opacity, because pdfmake fills are solid.
- All six are ≥7:1 against white, so white text on a band or solid header passes AA at small sizes, and in greyscale every accent prints as a dark grey and every tint as a light grey (wireframe "Print: Greyscale" toggle).
- Body text stays near-black `#1A1A1A`; secondary text `#5C5C66`; hairlines `#D9D9DE`. Colour never carries meaning alone.
- Each style has a default accent (Professional Blue, Modern Green, Minimal Graphite). The profile's `accent` is null until the person picks a swatch; while null, switching style also switches to that style's default. Once picked, it stays across style changes.
- No custom colour wheel in this epic (fewest decisions; FreshBooks' custom square is a later option).
- Migration: `ink BLACK → graphite`, `ink BLUE → blue`; documents already issued keep their snapshotted ink and print as before.

---

## 8. Per-style spec, direction by direction

Common to all: A4 portrait; body 9.5pt, line height 1.38; labels 7.5pt `#5C5C66`; table header 8pt bold; numbers, ids, dates and amounts in **IBM Plex Sans** (lining, tabular) as their own LTR nodes; Arabic always Thmanyah (D-PDF6). Fonts:

| Style | Hebrew | Arabic | English | Numbers |
|---|---|---|---|---|
| Professional | Frank Ruhl Libre for headings only, IBM Plex Sans Hebrew for body and table (gap 13) | Thmanyah Serif Display headings, Thmanyah Sans body | Frank Ruhl Libre headings, IBM Plex Sans body | Plex Sans |
| Modern | IBM Plex Sans Hebrew | Thmanyah Sans | IBM Plex Sans | Plex Sans |
| Minimal | Assistant | Thmanyah Sans | Assistant | Plex Sans |

### A · Quiet accent
| | Professional | Modern | Minimal |
|---|---|---|---|
| Margins | 34/40/50/40 | same | 44/56/56/56 |
| Header | business 15pt bold at start, logo fit 110×56 at end; 2.5pt accent rule; title+number 20pt | title+number 24pt with logo fit 96×48; figures strip (4 cells, 7.5pt labels / 11pt bold values) between 1pt accent lines | 40×2pt accent line, title 16pt, business name + id 9.5pt muted; logo 72×36 in its own column (fixes gap 6) |
| Tag | tint ground, accent text | solid accent, white text | outline-less, accent text |
| Parties | customer | meta, plain | from | to, plain | customer | meta, plain |
| Table | tint header, 0.5pt grey row lines | solid header white text, grey zebra | header underlined 1.5pt accent, no row lines, 6pt row padding |
| Total | 220pt panel, 1.5pt accent rule above grand 12.5pt | solid accent grand row, white | grand 15pt in accent |
| Transfer | tint panel | 0.75pt accent outline | plain |
| Signature | row, accent bar on mark | same | same |
| Footer | 1pt accent line + 7pt text | tint band, accent "MTB3A" | hairline + 7pt |

### B · Colour band (recommended)
| | Professional | Modern | Minimal |
|---|---|---|---|
| Margins | 34/40/50/40 | same | 44/56/56/56 |
| Page furniture | 8pt full-bleed top band; 40pt footer band | ~110pt full-bleed header band on page 1, 40pt compact band on later pages; 40pt tint footer band | 5pt top band; 40pt solid footer band |
| Header | business 15pt in accent at start, logo fit 110×56 at end, hairline, title+number 20pt | in the band: title+number 24pt white, tag white with accent text, business name 9.5pt white; logo fit 92×46 on a white plate at the end | title+number 17pt, business name muted; logo 72×36 |
| Parties | customer | meta | to | from (full contact), then tint figures strip (date, due, allocation, total) | customer | meta |
| Table | tint header, grey row lines | solid header, tint zebra | tint header, airy rows |
| Total | tint panel with accent rule, grand 12.5pt | solid accent grand row, white | tint panel |
| Transfer | tint panel | tint panel | plain |
| Footer | solid band: registration line white + "Issued with MTB3A · page" | tint band, ink text | solid band carrying all business details in white |

### C · Brand-led cards
| | Professional | Modern | Minimal |
|---|---|---|---|
| Page furniture | 9pt full-height rail at the start edge, every page | none | none |
| Header | letterhead like A-P, no rule | logo at start (end in RTL), title+number 22pt | centred logo 84×42, business name 12pt, id, address, contact; accent hairline; title 16pt |
| Parties | outlined cards r6: customer, meta | three tinted cards r6: from, to, meta | outlined cards r8 |
| Table | tint header, row lines | solid header with rounded ends, grey zebra | accent column titles, hairline, airy rows |
| Total | accent rule | card with solid grand row | 1.25pt accent outline card r8, grand 14pt in accent |
| Transfer | outlined card | tinted card | outlined card |
| Signature | line | hand box r4 (room for a stamp) | hand box |
| Footer | hairline | tint band | hairline |

---

## 9. pdfmake feasibility (pdfmake-rtl)

Existing techniques (no risk): table `fillColor` for headers, zebra, tint panels, total panel, strip and tag; `layout` line widths/colours per side (the mark's accent bar, the outline panels); images with `fit` for logo and signature image; `unbreakable` for transfer and the signature row; `headerRows` for the repeating table header; `footer(page, of)` for the footer text; watermark for drafts.

**New techniques (mark for the plan):**
1. **Page `background` layer** (`background: (page, size) => canvas`) for full-bleed bands, the top band and the C side rail. pdfmake supports it; it is new to our kit. Needed by B (all three styles) and C-Professional.
2. **Text over a band**: B-Modern's band content is normal content with a small top margin on page 1 and white text; the band rect itself is the background layer. Later pages use a smaller band and a compact header via `header(page)` instead of content.
3. **Rounded panels** (C only): `canvas` `rect` with `r` drawn behind content, which needs absolute/relative positioning and a known height (two-pass measure, or fixed heights). The riskiest item, and in RTL the most fragile. This is a main reason C is not recommended.
4. **Numbers in Plex Sans**: `kit.num` uses its own chain (`PlexLatin` first) instead of the style chain, so Professional's digits stop being Frank Ruhl old-style (gap 13). Small kit change.
5. **Colour gate**: `gate.test.ts`'s "ink only" assertion becomes "only the snapshot's accent, its tint, white and the three neutrals".

Not used anywhere: gradients, shadows, blur, opacity (except the draft watermark), rotated text (except the watermark).

---

## 10. Portal picker

Desktop (portal uses the width): controls on the start side (390px column), live A4 preview on the end side (sticky, on `--surface-2`), sample-type switch above it (Tax invoice / Receipt / Payment request) and "Page 1 of N". Save bar floats at the bottom (glass, as the shell's floating chrome).

- **Style**: three cards, each a thumbnail of that style rendered by the real renderer (build-time PNGs per style × preset, 18 images, regenerated by a script and checked in CI so they never drift), name under it. Radio group.
- **Colour**: six 30px swatches in 44px targets, radio group, the chosen name beside the group title.
- **Logo**: plate on `--hp-logo-plate` (paper white in both themes), Replace / Remove; empty: dashed plate + "Choose a file".
- **Signature**: card with the signature-image plate (same pattern as the logo), signer-name field, and the "Line to sign by hand" switch.
- **Document language**: segmented he / ar / en.
- **Preview**: `POST /v1/issued-documents/preview/pdf` with the unsaved settings as an override, rendered with `pdfjs-dist` (already shipped). Debounced 300 ms after the last change; the previous render stays until the new one is ready.

Phone (~390px): the same step stacked; preview card at the top opens full screen; style cards keep three-across thumbnails; swatches wrap to one row of six.

Icons: `[icon: image]` (empty logo plate), `[icon: signature]` (empty signature plate), `[icon: close]` (full-screen preview), `[icon: you]`, `[icon: reports]` (shell). If our set lacks image/signature icons they are a Claude Design order; the builder leaves the slot out until then.

---

## 11. Copy deck

Arabic is **draft** until the `arabic-copy-pass` skill and Basel/native review. English goes through /slopmonster. Existing strings are reused where marked.

### Portal
| Key (proposed) | ar (draft) | he | en |
|---|---|---|---|
| hosted.invoicing.steps.logo | تصميم المستند | עיצוב המסמך | Document design |
| hosted.invoicing.steps.defaults | الإعدادات الافتراضية | ברירות מחדל | Defaults |
| …design.style (existing defaults.style) | النمط | סגנון | Style |
| …design.colour | اللون | צבע | Colour |
| …design.colours.{blue,graphite,green,violet,wine,copper} | أزرق، رمادي داكن، أخضر، بنفسجي، خمري، نحاسي | כחול, גרפיט, ירוק, סגול, בורדו, נחושת | Blue, Graphite, Green, Violet, Wine, Copper |
| …design.logo (existing) | الشعار | לוגו | Logo |
| …design.choose (existing logo.choose) | اختيار ملف | בחירת קובץ | Choose a file |
| …design.replace | استبدال | החלפה | Replace |
| …design.remove | إزالة | הסרה | Remove |
| …design.uploading (existing) | جارٍ الرفع… | בהעלאה… | Uploading… |
| …design.signature | التوقيع | חתימה | Signature |
| …design.signatureImage | صورة التوقيع | תמונת חתימה | Signature image |
| …design.signerName | اسم الموقِّع | שם החותם | Signer name |
| …design.signByHand | سطر للتوقيع باليد | שורה לחתימה ידנית | Line to sign by hand |
| …design.language (existing) | لغة المستند | שפת המסמך | Document language |
| …design.sample.{inv,rcpt,req} | فاتورة ضريبية / إيصال / طلب دفع | חשבונית מס / קבלה / דרישת תשלום | Tax invoice / Receipt / Payment request |
| …design.preview | معاينة | תצוגה מקדימה | Preview |
| …design.previewError | تعذّر عرض المعاينة | התצוגה המקדימה לא נטענה | The preview didn't load |
| …design.retry | إعادة المحاولة | לנסות שוב | Try again |
| …design.page | صفحة {n} من {of} | עמוד {n} מתוך {of} | Page {n} of {of} |
| …unsaved | تغييرات غير محفوظة | שינויים שלא נשמרו | Unsaved changes |
| …discard | تجاهل التغييرات | ביטול השינויים | Discard changes |
| …save | حفظ | שמירה | Save |
| errors (existing logo.tooLarge / notImage) | reused for the signature image | | |

### On the document (server `pdf/labels.ts`, formal register)
| Key | ar (draft) | he | en |
|---|---|---|---|
| digitallySigned | موقّع رقميًا | נחתם דיגיטלית | Digitally signed |
| draftUnsigned | مسودة · غير موقّعة | מסמך טיוטה · לא נחתם | Draft · not signed |
| signHere | التوقيع | חתימה | Signature |
| continued | تابع | המשך | continued |
| cheque columns | رقم الشيك، البنك، الفرع، الحساب، تاريخ الصرف، المبلغ | מס׳ שיק, בנק, סניף, חשבון, תאריך פירעון, סכום | Cheque no., Bank, Branch, Account, Payable on, Amount |
| colAmount with currency | المجموع (₪) | סה״כ (₪) | Amount (₪) |

---

## 12. Decisions

| # | Decision | Principle | Research example |
|---|---|---|---|
| D1 | **Recommend B.** The complaint is "basic" at first sight, on a phone. A band is visible as a thumbnail, and B still gives a quiet Professional and an airy Minimal, so the three styles differ in structure. Costs (ink, background layer) are bounded; C's rounded cards are not. | Purpose; Says only what's needed (colour carries identity, no decoration) | FreshBooks' three structural layouts + one accent; Stripe's footer band |
| D2 | One accent from six presets, no colour wheel | Fewest decisions | FreshBooks presets; Zoho/QuickBooks per-element pickers avoided |
| D3 | The preview is the real PDF, beside the controls, live | Craft (no drift); Starts where they already are | Morning's sample beside settings; Xero's preview/PDF mismatch; Invoice4u's save-then-preview avoided |
| D4 | Style + colour + logo + signature in one step ("Document design"); terms and notes stay in Defaults | Grouping & mapping: controls near what they change | Sumit (logo, signature, template on one screen) [S] |
| D5 | Digital-signature mark is automatic, not a setting; image and hand line are optional settings | Nothing to set up | Morning and iCount: automatic digital signature + separate image signature |
| D6 | No UI copy about issued documents keeping their style | Says only what's needed; calm | iCount applies changes only to new documents |
| D7 | Optional fields print only when filled, no gaps | Simplicity | Zoho show/hide, Stripe custom fields |
| D8 | Logo: PNG/JPEG, scaled with `fit`, aspect kept; on a white plate inside bands | Craft | iCount's distorting fixed-size JPG avoided |
| D9 | Drafts and previews say "Draft · not signed" in the mark's place | Responsibility: never claim a signature that isn't there | Our own PAdES rule (MUT-641) |
| D10 | Style thumbnails are build-time renders of the real renderer | Craft; cost (no 3 extra live renders per change) | |
| D11 | Accent stays null (style default) until picked, then sticks across style changes | Agency; good defaults | FreshBooks accent independent of template |
| D12 | Numbers always in Plex Sans, aligned on the end edge with their header | Craft, legibility | Spike gaps 3 and 13 |

---

## 13. /apple-design self-check (portal picker only)

- **Response**: cards, swatches and buttons react on press (`:active` scale .97, 100 ms); the switch thumb moves on the same frame as the tap. The preview keeps the last render while the next loads, so a change never blanks the page.
- **Feedback kinds**: status (upload progress on the plate), completion (save bar returns to rest, quietly), error (preview error inline with Retry; file errors inline under the field). No toasts, no dialogs.
- **Spatial consistency**: on the phone the full-screen preview rises from the preview card and goes back down to it; swipe down, ✕ or Escape close it. Reduced motion: cross-fade.
- **Grouping & mapping**: each control sits next to its peers; the preview is beside, not after, the controls on desktop. The colour name next to the group title tells which swatch is chosen without relying on colour.
- **Agency / forgiveness**: Discard instead of "are you sure?"; Save is the only commit.
- **Materials**: the save bar is glass over scrolling content, the one floating layer; the paper is solid white in both themes (it is what prints).
- **Accessibility**: 44px targets for swatches (30px visual), radio-group semantics for style and colour, `role="switch"` for the hand line, preview has a text alternative ("Preview, Modern, Green, Tax invoice"), Dynamic Type: controls column is in rem and wraps; the paper scales, its text does not (it's an image of print).
- **Simplicity**: five controls, defaults that already look finished; nothing about fonts, sizes or per-element colours.
- **Open risk**: 18 style thumbnails are assets to keep in sync; mitigated by the generator script + CI check.

---

## 14. Constraints not met / questions for Basel

- **Fonts in the wireframe** load only if installed locally (`local()`); otherwise a system face stands in. The real PDF embeds the files. The page is self-contained.
- **Signature row pinned to the bottom** of the last page is not offered (pdfmake cost); it flows after notes.
- **Rounded panels** (direction C) need a new canvas-behind-content technique; flagged, not proven.
- **Questions for Basel** (product shape): (1) pick A, B or C; (2) the six presets and per-style defaults; (3) stamp: a separate uploaded stamp image, or is the hand-sign box enough? (research says stamp + signature is customary; not in the Shape); (4) overriding ADR-261's black-or-blue rule (needs his yes; new ADR).


## 11. Basel's answers (2026-12-10 21:30)

- **Direction: B, colour band.** Build B for all three styles. A and C stay in `wireframes.html` as history only.
- **Colour presets approved:** Blue, Graphite, Green, Violet, Wine, Copper; defaults Professional Blue, Modern Green, Minimal Graphite.
- **Stamp image in v1.** Signature row order (start to end): (a) digital-signature mark · (b) signature image + signer name · (d) stamp image, fit 80×80 pt, untinted · (c) line to sign by hand. Each optional part closes up with no gap when absent.
- **Picker:** the Signature card gets a second plate, "Stamp image", the same pattern as the signature-image plate (upload progress, replace, remove). Icon: `[icon: stamp]` only if our set has it; otherwise the plate shows no icon and it is a Claude Design order.
- **Copy (draft, through arabic-copy-pass at build):**

| key | ar | he | en |
|---|---|---|---|
| …design.stampImage | صورة الختم | תמונת חותמת | Stamp image |
| …design.stampRemove | إزالة الختم | הסרת החותמת | Remove stamp |

- **MUT-1593** (documents list, MUT-1585) opens the same issued PDF in a panel over the list (Basel picked layout A). No change here; the PDF it shows is the one this epic draws.
