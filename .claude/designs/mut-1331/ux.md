# MUT-1331 Receipts library v2: UX (final shape, 2026-12-06)

Status: **shape chosen by Basel** (layout A, dates only). Replaces the three-alternative draft (B and C are dropped; the draft is in git at a5522f388). Wireframes: `wireframes.html` (A: desktop list, tablet/phone grid, ar/en, light/dark). Principles cited by number from the ux-architect brief (1 Starts where they are, 2 Nothing to set up, 3 Fewest decisions, 4 Survives interruptions, 5 Calm, 6 Feels physical, 7 Arabic first, 8 Says only what's needed, 9 Accessible).

## Basel's answers (2026-12-06)
- Layout A: filter chips over the receipts.
- **Desktop = list, tablet and phone = grid, chosen by width. No toggle.** (Replaces "grid default remembered per device".)
- Chips: **Invoice date** and **Added** (upload date) only, each a date range. Invoice date also offers "No date yet". No source, type, books-check or search.
- Sort: invoice date only, newest or oldest.
- Saved views: none. Filters live in the URL.
- Selection + floating "Download zip" bar at every width.
- Source filtering: not needed now (MUT-1337 stays Backlog).

## 1. Where it lives
Expenses › Receipts (`/p/$profileId/expenses/receipts`), tabs To review / Filed / All unchanged. URL keys only: `inv` (preset) or `invFrom`/`invTo`, `inv=none`, `added` or `addedFrom`/`addedTo`, `sort=invoice_desc|invoice_asc`. No `layout` key, no localStorage. Selection is not in the URL. Signed-out local mode has no library. Phone app: unchanged here.

**Layout by width (no control):** at >= 1024 px the list (HostedTable); below it the grid of cards (today's, with server thumbnails). Resizing swaps the layout and keeps filters and selection.

**List columns (desktop):** checkbox, thumbnail, Invoice date (sortable header, `aria-sort`), Added (date + 24-hour time), Vendor (file name, muted, when none), Amount + currency, Status (+ existing books-check flag), email mark. Only Invoice date sorts; the Added and other headers are plain.

## 2. Journey
Accountant asks for "Sep–Oct". Owner opens Receipts, presses the Invoice date chip, picks Last VAT period (the real range is shown beside it), reads "36 receipts", presses "Download these 36" in the count line (or selects all and uses the bar), and the browser saves `receipts-2026-09-01_2026-10-31.zip`. No setup (2). Filters survive reload, Back from a receipt and a shared link (4). Read-only viewers get the same page minus Upload and the move menu; download is reading.

## 3. Flows
- **F1 Invoice date.** Chip opens a popover from the chip (desktop) or a bottom sheet (phone/tablet). Options: Any time · This month · Last month · Last VAT period · This year · Custom (From/To, native date inputs, applies as soon as one is set, inverted range swaps) · divider · No date yet. Each preset shows its real range («أيلول–تشرين الأول 2026»). Choosing closes the popover (the sheet stays until Done). Last VAT period follows the profile's VAT rhythm (MUT-782): bimonthly = last complete two months, yearly = last year, monthly and none = hidden.
- **F2 Added.** Same, no "No date yet". Combines with F1 (AND).
- **F3 No date yet.** To-review receipts the reader could not date. Any invoice range leaves them out; this option lists them.
- **F4 Sort.** One control, "Invoice date" with newest/oldest; in the list the Invoice date header toggles it. Default (nothing chosen) = newest added, as today. Receipts without an invoice date go last.
- **F5 Count line.** "N receipts" + Clear filters when a filter is active. With a date filter active and nothing selected, a text action "Download these N" sits on the count line (kept: it fits dates-only filtering; it uses the MUT-1336 filter mode, dates only).
- **F6 Selection** (all widths): desktop list: checkbox column always visible (list), Shift-click range, Cmd/Ctrl-click; tablet/phone grid: Select button enters selection (no hover on touch), card checkbox. In selection mode a click toggles instead of opening. Header checkbox selects the loaded rows (<= 24), then the bar offers "Select all N" = every match. Esc, Clear or any tab/filter/sort change clears the selection (D6). The bar: floating glass bar at the bottom, "N selected · Clear · Download zip", rises from the bottom and returns there; the page pads its end by the bar's height.
- **F7 Download zip.** Busy "Preparing…", hidden form post, browser saves the file; no toast; selection stays. Over 200: disabled + "Up to 200 per zip" (notice). Over 500 MB after the mint: "Over 500 MB. Select fewer." Failed: "Couldn't prepare the zip." + Try again.
- **F8 Open a receipt.** Outside selection mode a row/card opens its page; Back keeps filters and scroll.
- **F9 Empty.** No receipts at all and per-tab empties: today's. Filters match nothing: "No receipts match" + Clear filters (existing empty-state scene).
- **F10 Upload while filtered.** The uploading card shows at the top; filters are not cleared.
- **F11 Refile / delete (MUT-1327/1328, landed on main).** A receipt refiled or removed leaves the current result with the existing "leaving" state; the count line and any "All N selected" selection update (a selected receipt that leaves drops out of the selection). Its invoice date follows the source of truth (MUT-1335 AC3), so a refile can move it in or out of an invoice-date filter. The delete guard and refile menu stay as shipped; nothing new on this page.

## 4. States
Availability (checking / off / on) · tabs with unfiltered counts · chips: none / 1 / 2 active / popover or sheet open / custom half-set · count line · results: loading, list (desktop), grid (tablet/phone), uploading cards, Show more (24 per page), unreachable (Retry), empty library, empty tab, no matches · row/card: image thumb, PDF thumb, PDF fallback tile, reading…, flagged, email mark, selected, leaving · selection bar: hidden / none selected / N selected / Select all N / All N selected / over count / preparing / over size / failed · viewer: writer / read-only · light / dark · RTL (ar, he) / LTR (en).

## 5. Decisions
| # | Decision | Why |
|---|---|---|
| D1 | Two chips, always "Invoice date" and "Added"; never a bare "Date" | Grouping; no mix-up of the two dates |
| D2 | Presets show their real range | 8: the value replaces an explainer |
| D3 | Last VAT period follows the profile's VAT rhythm | 2; MUT-782 |
| D4 | No date yet is an invoice-date option; ranges exclude undated | exact ranges for the accountant |
| D5 | Filters in the URL only; no saved views | 4; Basel |
| D6 | Any filter/tab/sort change clears the selection | what is selected = what is matched |
| D7 | "Select all N" = every match, with the number | Gmail |
| D8 | Count cap shown before pressing; size cap after the mint | warn before problems |
| D9 | No success toast after a zip | 5 |
| D10 | Over-cap = butter notice, failure = rose line, both on the bar | DESIGN.md roles |
| D11 | Phone/tablet: Select button enters selection | 9 |
| D12 | **List on desktop, grid on tablet/phone by width; no toggle, no stored layout** | Basel |
| D13 | Popover from its chip; sheet on narrow widths | apple-design §7 |
| D14 | Bar: floating translucent layer, no scrim | §12 |
| D15 | Selected card: thumbnail eases to .94 + check fills; reduced motion = check only | 6; §14 |
| D16 | No new icons; email mark = existing `EmailSourceMark` | RULES §4 |
| D17 | Amounts keep their own currency; no totals | ADR-004 |
| D18 | 24-hour times, Western digits, Levantine months | house rules |
| D19 | Read-only: same page minus Upload and the move menu | 8 |
| D20 | Zip name carries the date range | Expensify |

## 6. Copy deck (ar / en / he), keys `hosted.receipts.library.*`
Minimal; Arabic first; Hebrew is a draft for MUT-686's reviewer. Western digits. Arabic plurals use the house template.

| Key | ar | en | he |
|---|---|---|---|
| filter.invoiceDate | تاريخ الفاتورة | Invoice date | תאריך חשבונית |
| filter.added | تاريخ الإضافة | Added | תאריך הוספה |
| filter.value | {label}: {value} | {label}: {value} | {label}: {value} |
| filter.remove | أزل {label} | Remove {label} | הסרת {label} |
| preset.any | كل الوقت | Any time | כל הזמן |
| preset.thisMonth | هذا الشهر | This month | החודש |
| preset.lastMonth | الشهر الماضي | Last month | החודש שעבר |
| preset.vatPeriod | فترة الضريبة الأخيرة | Last VAT period | תקופת המע״מ האחרונה |
| preset.thisYear | هذه السنة | This year | השנה |
| preset.custom | مخصّص | Custom | טווח מותאם |
| preset.from / to | من / إلى | From / To | מ־ / עד |
| preset.noDate | بلا تاريخ بعد | No date yet | עדיין בלי תאריך |
| done | تم | Done | סיום |
| count (plural) | إيصال واحد · إيصالان · {n} إيصالات · {n} إيصالًا · {n} إيصال | 1 receipt · {n} receipts | קבלה אחת · {n} קבלות |
| clearFilters | مسح الفلاتر | Clear filters | ניקוי מסננים |
| downloadThese | تحميل {n} | Download these {n} | הורדת {n} |
| sort.label | ترتيب | Sort | מיון |
| sort.invoiceDesc | تاريخ الفاتورة، الأحدث | Invoice date, newest | תאריך חשבונית, מהחדש |
| sort.invoiceAsc | تاريخ الفاتورة، الأقدم | Invoice date, oldest | תאריך חשבונית, מהישן |
| col.invoice / added / vendor / amount / status | تاريخ الفاتورة · أُضيف · المورّد · المبلغ · الحالة | Invoice date · Added · Vendor · Amount · Status | תאריך חשבונית · נוסף · ספק · סכום · סטטוס |
| row.invoice | الفاتورة {date} | Invoice {date} | חשבונית {date} |
| row.added | أُضيف {date} | Added {date} | נוסף {date} |
| select | تحديد | Select | בחירה |
| selectOne (aria) | حدّد {name} | Select {name} | בחירת {name} |
| cancel | إلغاء | Cancel | ביטול |
| selected (plural) | إيصال واحد محدّد · إيصالان محدّدان · {n} إيصالات محدّدة · {n} إيصالًا محدّدًا · {n} إيصال محدّد | {n} selected | {n} נבחרו |
| selectAllMatching | تحديد الكل · {n} | Select all {n} | בחירת כל ה־{n} |
| allSelected | الكل محدّد · {n} | All {n} selected | כל ה־{n} נבחרו |
| clearSelection | إلغاء التحديد | Clear | ביטול הבחירה |
| zip.download | تحميل (zip) | Download zip | הורדה (zip) |
| zip.preparing | جارٍ التحضير… (existing) | Preparing… | בהכנה… |
| zip.overCount | 200 إيصال على الأكثر في الملف | Up to 200 per zip | עד 200 קבלות בקובץ |
| zip.overSize | أكبر من 500 ميغابايت. حدّد أقل. | Over 500 MB. Select fewer. | מעל 500MB. בחרו פחות. |
| zip.failed | تعذّر تحضير الملف. | Couldn't prepare the zip. | הכנת הקובץ נכשלה. |
| zip.retry | حاول مجددًا | Try again | ניסיון חוזר |
| empty.noMatch | لا إيصالات مطابقة | No receipts match | אין קבלות מתאימות |

Dropped from the earlier deck: search, source, type, books-check filter, amount/added sorts, grid/list labels, B and C keys. Zip names stay Latin; index.csv headers follow the profile's language.

## 7. Accessibility (9)
Chips are buttons with `aria-haspopup`, `aria-expanded`; options `menuitemradio`; the chip's remove control is its own focusable button. Row/card checkbox `role="checkbox"`, 44x44 target, visible on focus. Space toggles, Shift+Space ranges, Esc clears. The count and "N selected" are polite live regions. The list is a table with headers and `aria-sort` on Invoice date. Dates/amounts in `<bdi>`, file names `dir="ltr"`. At 390 px: chips scroll in their own row, no page scroll, the bar wraps its notice, sheets fill the width.

## 8. Analytics (ADR-236, release-only)
`receipts_filtered {filters: csv of inv, inv_none, added, sort}` on change (debounced) · `receipts_selected_downloaded {count, mode: ids|filter}` · `receipts_zip_refused {reason}`. `receipts_layout_changed` and `receipt_preview_opened` are dropped (no toggle).

## 9. /apple-design pass (changes made)
- Familiarity/Simplicity: the toggle, search, three extra chips and the sort menu's five options are gone; one sort (a header on desktop, one menu entry elsewhere).
- Layout follows the device instead of asking: list where a pointer and width allow scanning columns, grid where thumbnails matter on touch (Agency without a setting).
- Feedback: counts and the real range stay visible; cap warned before pressing; selection clears when what is matched changes.
- Spatial consistency: popover grows from its chip, sheet returns down; the bar rises from and returns to the bottom edge.
- Restraint/reduced motion: only two moving things (selected-thumbnail ease, bar rise); both have reduced-motion forms; nothing moves while reading.
- Copy: dropped every hint; labels and numbers only.

## 10. Moments (moments-designer decision)
No Claude Design assets. Stills: the existing empty-state scene is reused for "No receipts match". Motion (in-code, no art): selected thumbnail scale .94 -> 1 + check fill, 160 ms ease-out; bar enters translateY(100%) -> 0 at 220 ms (standard ease-out), leaves the same path in 160 ms; reduced motion: opacity only, 0 ms movement. Haptics/sound: none (portal). Zip busy -> done has no moment: the browser's download is the confirmation.
