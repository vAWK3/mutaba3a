# MUT-1331 Receipts library v2: UX (epic-ops ux-architect, 2026-12-06)

Inputs: `shape.md`, `research.md`, today's `ReceiptsGallery.tsx` / `ReceiptCard.tsx`, `DESIGN.md`, `COMPONENT_REGISTRY.md`, `PeriodDownloads.tsx` (the period zip), Basel's memory rules. Wireframes: `wireframes.html` (three alternatives, desktop + phone width, ar/en, light/dark, 13 states). Status: **waiting for Basel's pick (A/B/C)**. Everything below holds for all three unless a section says which.

Principles are cited by number from the ux-architect brief (1 Starts where they are, 2 Nothing to set up, 3 Fewest decisions, 4 Survives interruptions, 5 Calm, 6 Feels physical, 7 Arabic first, 8 Says only what's needed, 9 Accessible) and from `/apple-design` §16 (Familiarity, Agency, Simplicity, Wayfinding, Grouping & mapping, Feedback).

---

## 1. Information architecture

### Objects and names
| Object | ar | en | he | Notes |
|---|---|---|---|---|
| Receipt (file in the library) | إيصال | Receipt | קבלה | existing |
| Invoice date | تاريخ الفاتورة | Invoice date | תאריך חשבונית | Filed: the expense's date. To review: the date read from it, else none |
| Date added | تاريخ الإضافة | Added | תאריך הוספה | `receivedOn`, any source. Not «تاريخ الرفع»: an emailed receipt was never uploaded (research §3) |
| No date yet | بلا تاريخ بعد | No date yet | עדיין בלי תאריך | an invoice-date option only |
| Source | المصدر: رفع · بريد | Source: Upload · Email | מקור: העלאה · דוא״ל | "From phone" later |
| Type | النوع: صورة · PDF | Type: Image · PDF | סוג: תמונה · PDF | |
| Books check flag | فحص الدفاتر | Books check | בדיקת הספרים | existing product term; the card keeps the existing flag words (مطابقة محتملة، نسخة) |
| Selection | تحديد | Select | בחירה | |
| Zip | (zip) | zip | (zip) | written as the period downloads already do: «الإيصالات (zip)» |

### Where it lives
- Portal: Expenses › Receipts (`/p/$profileId/expenses/receipts`), unchanged place. Tabs To review / Filed / All stay first (status is the most used filter; Familiarity).
- Every filter, the sort and the layout are URL keys, as `/income` does (`useIncomeFilters` model): `inv=vat|last_month|…|none` or `invFrom/invTo`, `added=…` or `addedFrom/addedTo`, `source`, `type`, `flagged=1`, `q`, `sort`, `layout`. The URL is the saved view and the link an accountant can be sent (1, 4). Selection is not in the URL (it is a momentary act).
- The layout (grid/list) is also remembered on the device for the next visit without a URL (localStorage, try/catch).
- Phone app (Flutter): no new UI in this epic; its receipts tab takes the server thumbnails later.
- Signed-out local mode: no receipts library, nothing here applies.

### Entry points
1. Expenses › Receipts tab (today).
2. A shared/bookmarked URL with filters (an accountant's "Sep–Oct" link opens already filtered).
3. Home's receipt strip and the books-check batch banner keep linking here (To review); unchanged.
4. Later candidates (not v1, noted for the planner): the VAT-period reminder (MUT-782/603) and the client book could deep-link to `?inv=vat` with the period. That is principle 1 at its strongest; recommended as a follow-up ticket.

---

## 2. Journey

**First time (owner, desktop, end of the VAT period).** The accountant writes on WhatsApp: "send me Sep–Oct". The owner opens Receipts. Today's page is there, now with filters and real PDF previews. They pick Invoice date › Last VAT period (it already names "أيلول–تشرين الأول 2026"), see "36 إيصالًا", select all 36, press Download zip, and the browser saves `receipts-2026-09-01_2026-10-31.zip` (originals + index.csv). They attach it to WhatsApp or email. No settings, no setup (2).

**Hundredth time.** The URL from last period is in their history, or they open the page and the same two clicks get them there. In C it is one stepper press. The phone at 390px does the same job when they are away from the desk (select all → Download); the sticky bar is in thumb reach (9).

**Finding one receipt (any day, any device).** Type the vendor or a piece of the file name; the grid narrows as they type (debounced); the PDF shows its first page, so they recognise it without opening (research Steal 5).

**Tidying (weekly).** To review + Source: Email to see what arrived by mail; Invoice date › No date yet to find what the reader couldn't date; Books check to see flagged ones.

**Accountant / read-only viewer.** Same page, same filters, same zip. No Upload, no ⋯ menu. Download is reading.

**Interruptions (4).** Filters survive a reload, a back from a receipt's page and a shared link (URL). The selection survives opening a receipt and coming back (kept in page state while the route stays mounted; lost on reload, by design: a stale selection of 40 is a trap). A zip that failed says so on the bar with Try again; nothing half-downloads silently.

---

## 3. Flows (common to A/B/C; alternative-specific steps marked)

### F1 Narrow by invoice date (preset)
1. A: press the Invoice date chip → popover from the chip (desktop) / bottom sheet (phone). B: the Invoice date group in the side panel (desktop) / Filters sheet (phone). C: the period picker (kind Month / VAT period / Year, basis "By invoice date") steps by period.
2. Options: Any time · This month (كانون الأول 2026) · Last month (تشرين الثاني 2026) · Last VAT period (أيلول–تشرين الأول 2026) · This year (2026) · Custom (From/To) · ─ · No date yet. Each preset shows the real range beside it, so no explainer is needed (8).
3. Choosing closes the popover (desktop; the sheet stays until Done on the phone), the chip shows "Invoice date: Sep–Oct 2026 ✕", the count line updates, the selection clears.
- Last VAT period follows the profile's VAT rhythm (MUT-782 `VatPeriodKind`; dealer-type default when unset): BIMONTHLY = the last complete two-month period, MONTHLY = hidden (it equals Last month), YEARLY = last year, NONE = hidden. Decided here (2).
- Custom: two native date inputs; applies as soon as either is set (no Apply button, 3). An inverted range swaps silently.

### F2 Narrow by date added
Same as F1 with the Added chip/group; no "No date yet" (every receipt has one). Combinable with F1: both apply (AND). C keeps the non-basis date under More filters.

### F3 No date yet
Invoice date › No date yet: To-review receipts the reader couldn't date (Filed always have a date). Under any invoice-date range those receipts are excluded (shape Q2, recommended); this option is how to reach them. Count shows like any other filter.

### F4 Search
One field, "Vendor or file name". Debounced 300 ms, `q` in the URL, Esc in the field clears it. Matches vendor (filed: the expense's; to review: the read vendor) or file name. Arabic, Hebrew and Latin as typed (`dir="auto"`).

### F5 Sort
Sort menu: Newest added (default) · Oldest added · Invoice date, newest · Invoice date, oldest · Amount, highest. In the list layout the Invoice date, Added and Amount column headers are the sort control too (`aria-sort`). Receipts without an invoice date go last under invoice sorts. Amount sorts in each receipt's own currency with no conversion (ADR-004): ₪ and $ interleave by number; acceptable for "find the big ones" and stated nowhere (8). C defaults to the sort of its basis date so its month headings follow the period.

### F6 Grid or list
Toggle Grid · List. Grid = today's cards with server thumbnails. List columns: checkbox (in selection mode; always in B) · thumbnail · Invoice date · Added (date + 24-hour time) · Vendor (file name, muted, when none) · Amount + currency · Status (+ books-check flag) · Source. At ≤760px the list is a row: thumbnail, vendor or file name, amount; second line status · "Invoice 12 أيلول" · "Added 14 أيلول" · ✉. Remembered per device and in the URL.

### F7 Selection
- **Enter:** A: the card's checkbox (shows on hover/focus on desktop), Cmd/Ctrl-click a card, or Select. B: the always-visible checkbox column. C: Select, Cmd/Ctrl-click, or a month heading's Select all. Phone (all): Select (no hover on touch; long-press is undiscoverable, so it is not the only way).
- **Select one:** in selection mode a click on a card toggles it (it no longer opens). The thumbnail eases in (scale .94) and a check fills; reduced motion: no scale, the check only (6).
- **Range:** Shift-click selects from the last clicked to this one (Drive).
- **Select all loaded:** the list header checkbox selects the loaded rows (≤24 per page); then the bar offers "Select all 36", which means *every receipt matching the filters*, not just the loaded page (Gmail; research Avoid 2). Then the bar says "All 36 selected".
- **Clear:** Clear on the bar, Esc, or Cancel. Changing any filter, tab or search clears the selection (what's selected must be what's matched; Feedback).
- **Bar:** floating glass bar pinned to the bottom of the viewport (apple-design §12): "3 selected · Clear · Download zip". It rises from the bottom and returns there (§7). It never covers the last row: the page pads its end by the bar's height.

### F8 Download zip
1. Download zip → button busy "Preparing…" (`aria-busy`), the server mints a ticket (ids, or the filter for "all N matching") and refuses over the caps before fetching anything.
2. Accepted → a hidden form post; the browser's own download shows the file (`receipts-<from>_<to>.zip`, or `receipts-<today>.zip` with no date filter). The bar returns to normal; no toast (5: quiet success, the browser already says it). The selection stays, so a second press is possible.
3. **Over count (>200):** known before pressing: Download is disabled and the bar says "Up to 200 per zip" (butter, a notice, not an error). Narrow the filter or select fewer.
4. **Over size (>500 MiB):** known only after the mint: the bar says "Over 500 MB. Select fewer." and Download stays off until the selection changes.
5. **Failed** (mint error, offline, or the stream refusing and coming back with `#download-error=…` as MUT-578 does): the bar says "Couldn't prepare the zip." with Try again (rose). Offline: same line, no special wording (the portal is online-only signed in).
6. C only: with nothing selected the bar is always there as "Download 36 receipts" for the current filter; with a selection it becomes F7's bar.

### F9 Open a receipt
Outside selection mode a card or row opens its receipt page, as today; Back returns to the same filters (URL) and scroll position.

### F10 Empty and no-match
- No receipts at all (All, no filters): today's empty (scene, "No receipts yet", body, Upload, the receipts-by-email address).
- Tab empty, no filters: today's per-tab empty ("Nothing to review", "No filed receipts yet").
- Filters/search match nothing: "No receipts match" + Clear filters (research Avoid). The scene placeholder is the existing empty-state art `[D? still: existing empty-state scene]`; no new art expected.

### F11 Read-only viewer
No Upload, no ⋯ (move) menu, no books-check actions. Filters, search, sort, layout, selection and zip all present. No lock note on this page (nothing they try is refused).

### F12 Upload while filtered
An upload lands in To review (today's AC2). If the active filters would hide it, the uploading card still shows at the top while it uploads, then the count line updates; the page does not clear the person's filters (Agency). The existing "added to To review" toast stays.

---

## 4. State inventory (the Receipts page)

| Area | States |
|---|---|
| Availability | checking (skeleton) · off (`ReceiptsUnavailable`) · on |
| Status tabs | To review n · Filed n · All (counts unaffected by filters; they describe the library) |
| Filter controls | none active · 1..6 active (chips filled / panel groups set / period set) · popover or sheet open · custom range half-set |
| Count line | "N receipts" (matchingCount from the first page) · + Clear filters when any filter is active · hidden while loading |
| Results | loading (skeleton cards/rows) · grid · list · uploading card(s) at the top · Show more (24 per page) · loading more · unreachable (Retry, `QueryView`) · empty library · empty tab · no matches |
| Card / row | image thumb · PDF with thumbnail (page 1 + PDF tag) · PDF fallback tile ("PDF" + file name: thumbnail not made yet, encrypted, or failed) · image fallback = today's original · reading… · flagged (flag word) · from email (✉ mark, label on hover) · selected · leaving (moved) |
| Selection bar | hidden · "None selected" (mode on) · "N selected" · offers "Select all N" · "All N selected" · over count (disabled + notice) · preparing · over size · failed + Try again |
| C extras | period kind All / Month / VAT period / Year · basis invoice / added · next disabled at the current period · More filters open/closed · month headings with Select all |
| Viewer | owner/writer · read-only (no Upload, no ⋯) |
| Theme / direction | light · dark · RTL (ar, he) · LTR (en) |

Thumbnail states come from the server field (decided): `thumbnail: ready | pending | none`. Pending and none look the same (fallback); the card does not say "preparing preview" (8).

---

## 5. The three alternatives

### A · Chips over the grid (Drive-like) — **recommended**
- **Thesis:** today's page plus one row of filter chips; each chip opens where it is; selection by a hover checkbox and Shift-click ranges.
- **Best at:** finding one receipt and daily tidying; familiar from Drive and Gmail; the smallest change to the page people already know.
- **Costs:** the period handoff is 4 clicks (chip, preset, Select all N, Download). On the phone the chips scroll sideways in their own row.
- **Learns from:** Google Drive (filter chips, Shift/Cmd-click, multi-download zip), Gmail (select all matching), Google Photos (selection bar).

### B · Filter panel, list first
- **Thesis:** a standing filter panel at the side on desktop (a sheet on the phone) shows every option at once; the list is the first layout, with a checkbox column always there.
- **Best at:** bulk work for heavy sorters and accountants: both dates, amount and source in one row; many filters combined without opening menus.
- **Costs:** the panel always takes ~250px; previews are small in the list; heavy for someone after one receipt; a new pattern in the portal (no other page has a standing panel). The phone needs a full sheet with "Show N receipts".
- **Learns from:** Dext and Hubdoc (list with both dates), Expensify Classic (Show filters, then the header checkbox), iCount/Rivhit (columns).

### C · Period first
- **Thesis:** a large period picker drives both the page and the zip, with "Download these N" always on screen: the period is what the accountant asks for, so it comes first.
- **Best at:** month and VAT-period handoff in 2 clicks; month headings in the grid with Select all per month.
- **Costs:** the second date, source and type sit behind More filters; further from finding one receipt; an always-on Download can be pressed on "All time" (then the cap usually refuses it); the most new UI to build and test.
- **Learns from:** Morning/Green Invoice (accountant pack by period), Apple Photos (month sections, select a month), Expensify (zip named by the filter).

### Recommendation: A
1. **Familiarity + Simplicity:** the page people know stays; one row is added. Drive's chips are the most widely learned filter pattern in the research, and Gmail's "select all N" makes "everything in Sep–Oct" exact.
2. **It serves all three jobs equally.** C optimises the handoff and taxes the other two jobs; B optimises sorting and taxes the phone and the one-receipt search.
3. **Grouping & mapping:** each date has its own chip with its own popover; the two dates can't be confused (research Avoid 1), and the chip shows the real range ("Sep–Oct 2026"), so no hint is needed (8).
4. **Cost:** smallest build (chips reuse `.hp-chip`, popover anchored to its trigger, the list on `HostedTable`), smallest QA surface.
5. **The handoff gap is closeable cheaply** if Basel wants it (open question 5): when a date filter is active and nothing is selected, the count line carries a text action "Download these 36" (C's best idea, without C's always-on bar).

---

## 6. Decisions (with principle and research example)

| # | Decision | Why |
|---|---|---|
| D1 | Two date filters, always labelled "Invoice date" and "Added"; never a bare "Date" | Grouping & mapping; research Avoid 1 (Dext/Hubdoc confusion) |
| D2 | Presets show their real range beside the name ("Last VAT period · Sep–Oct 2026") | 8 Says only what's needed: the value replaces an explainer |
| D3 | Last VAT period follows the profile's VAT rhythm; hidden when monthly (= Last month) or none | 2 Nothing to set up; infer from data already held (MUT-782) |
| D4 | No date yet is an invoice-date option; ranges exclude undated receipts | shape Q2; keeps ranges exact for the accountant |
| D5 | Filters live in the URL; no saved views in v1 | 4 Survives interruptions; the link is the saved view; `/income` precedent |
| D6 | Any filter/tab/search change clears the selection | Feedback: what's selected = what's matched; research Avoid 2 |
| D7 | "Select all N" means every match, said with the number | Gmail; research Steal 3 |
| D8 | Count cap shown before pressing (disabled + "Up to 200 per zip"); size cap after the mint | Feedback: warn before problems; research Avoid 3 |
| D9 | No success toast after a zip; the browser's download is the confirmation | 5 Calm |
| D10 | Over-cap is a butter notice, failure a rose line, both on the bar where the action is | DESIGN.md colour roles; Grouping |
| D11 | Phone width: Select button enters selection; long-press not required | 9 Accessible; discoverability on touch |
| D12 | Grid stays the default layout (A, C); list remembered per device | research Avoid 6 (gallery-less tables); Flexibility |
| D13 | Popovers grow from their chip; the phone uses a bottom sheet that returns down | apple-design §7 spatial consistency |
| D14 | Selection bar: floating translucent layer over content, no scrim | apple-design §12: non-blocking panel, translucency without dimming |
| D15 | Selected card: thumbnail eases to .94 and a check fills; reduced motion = check only | 6 Feels physical; §14 reduced motion |
| D16 | No new icons invented: source = existing `EmailSourceMark`; grid/list are words; chevrons from the existing set | RULES §4 (Claude Design for icons) |
| D17 | Amounts keep their own currency in the list and in sort; no totals anywhere on the page | ADR-004; "no totals" rule extends naturally (this is not home, but a total of mixed currencies would mislead) |
| D18 | Times 24-hour (14:05), Western digits, Levantine months via `getLocale` | house rules (MUT-587, 24-hour fix) |
| D19 | Read-only sees the same page minus Upload and ⋯; no lock note | 8; download is reading (shape) |
| D20 | Zip file name names the filter's date range | Expensify; research Steal 7 |

---

## 7. Copy deck (ar / en / he)

Proposed keys under `hosted.receipts.library.*` in `src/hosted/i18n/{ar,en,he}.json`. Existing keys reused are marked (existing). Western digits. Arabic plurals use the house template (1, 2, 3–10, 11–99, other).

| Key | ar | en | he |
|---|---|---|---|
| search.placeholder | المورّد أو اسم الملف | Vendor or file name | ספק או שם קובץ |
| filter.invoiceDate | تاريخ الفاتورة | Invoice date | תאריך חשבונית |
| filter.added | تاريخ الإضافة | Added | תאריך הוספה |
| filter.source | المصدر | Source | מקור |
| filter.type | النوع | Type | סוג |
| filter.flagged | فحص الدفاتر | Books check | בדיקת הספרים |
| filter.value | {label}: {value} | {label}: {value} | {label}: {value} |
| filter.remove | أزل {label} | Remove {label} | הסרת {label} |
| source.upload | رفع | Upload | העלאה |
| source.email | بريد | Email | דוא״ל |
| source.any | كل المصادر | Any source | כל המקורות |
| type.image | صورة | Image | תמונה |
| type.pdf | PDF | PDF | PDF |
| type.any | كل الأنواع | Any type | כל הסוגים |
| preset.any | كل الوقت | Any time | כל הזמן |
| preset.thisMonth | هذا الشهر | This month | החודש |
| preset.lastMonth | الشهر الماضي | Last month | החודש שעבר |
| preset.vatPeriod | فترة الضريبة الأخيرة | Last VAT period | תקופת המע״מ האחרונה |
| preset.thisYear | هذه السنة | This year | השנה |
| preset.custom | مخصّص | Custom | טווח מותאם |
| preset.from | من | From | מ־ |
| preset.to | إلى | To | עד |
| preset.noDate | بلا تاريخ بعد | No date yet | עדיין בלי תאריך |
| count (plural) | إيصال واحد · إيصالان · {n} إيصالات · {n} إيصالًا · {n} إيصال | 1 receipt · {n} receipts | קבלה אחת · {n} קבלות |
| clearFilters | مسح الفلاتر | Clear filters | ניקוי מסננים |
| sort.label | ترتيب | Sort | מיון |
| sort.uploadedDesc | الأحدث إضافةً | Newest added | נוספו לאחרונה |
| sort.uploadedAsc | الأقدم إضافةً | Oldest added | נוספו ראשונות |
| sort.invoiceDesc | تاريخ الفاتورة، الأحدث | Invoice date, newest | תאריך חשבונית, מהחדש |
| sort.invoiceAsc | تاريخ الفاتورة، الأقدم | Invoice date, oldest | תאריך חשבונית, מהישן |
| sort.amountDesc | المبلغ، الأعلى | Amount, highest | סכום, מהגבוה |
| layout.grid | شبكة | Grid | רשת |
| layout.list | قائمة | List | רשימה |
| col.vendor | المورّد | Vendor | ספק |
| col.amount | المبلغ | Amount | סכום |
| col.status | الحالة | Status | סטטוס |
| col.source | المصدر | Source | מקור |
| row.invoice | الفاتورة {date} | Invoice {date} | חשבונית {date} |
| row.added | أُضيف {date} | Added {date} | נוסף {date} |
| select | تحديد | Select | בחירה |
| selectOne (aria) | حدّد {name} | Select {name} | בחירת {name} |
| cancel | إلغاء | Cancel | ביטול |
| selected (plural) | إيصال واحد محدّد · إيصالان محدّدان · {n} إيصالات محدّدة · {n} إيصالًا محدّدًا · {n} إيصال محدّد | {n} selected | {n} נבחרו (1: קבלה אחת נבחרה) |
| noneSelected | لم يُحدَّد شيء | None selected | לא נבחר דבר |
| selectAllMatching | تحديد الكل · {n} | Select all {n} | בחירת כל ה־{n} |
| allSelected | الكل محدّد · {n} | All {n} selected | כל ה־{n} נבחרו |
| clearSelection | إلغاء التحديد | Clear | ביטול הבחירה |
| zip.download | تحميل (zip) | Download zip | הורדה (zip) |
| zip.preparing | جارٍ التحضير… (existing `preview.preparing`) | Preparing… | בהכנה… |
| zip.overCount | 200 إيصال على الأكثر في الملف | Up to 200 per zip | עד 200 קבלות בקובץ |
| zip.overSize | أكبر من 500 ميغابايت. حدّد أقل. | Over 500 MB. Select fewer. | מעל 500MB. בחרו פחות. |
| zip.failed | تعذّر تحضير الملف. | Couldn't prepare the zip. | הכנת הקובץ נכשלה. |
| zip.retry | حاول مجددًا | Try again | ניסיון חוזר |
| empty.noMatch | لا إيصالات مطابقة | No receipts match | אין קבלות מתאימות |
| showMore | عرض المزيد (existing) | Show more | הצגת עוד |
| pdf | PDF (existing `receipts.pdf`) | PDF | PDF |
| B: filters | الفلاتر · {n} | Filters · {n} | מסננים · {n} |
| B: showN | اعرض {count} | Show {count} | הצגת {count} |
| C: kind.month / vat / year / all | شهر · فترة الضريبة · سنة · كل الوقت | Month · VAT period · Year · All time | חודש · תקופת מע״מ · שנה · כל הזמן |
| C: basis.invoice / added | حسب تاريخ الفاتورة · حسب تاريخ الإضافة | By invoice date · By date added | לפי תאריך חשבונית · לפי תאריך הוספה |
| C: prev / next (aria) | الفترة السابقة · الفترة التالية | Previous period · Next period | התקופה הקודמת · התקופה הבאה |
| C: moreFilters | فلاتر أخرى | More filters | מסננים נוספים |
| C: downloadThese | تحميل {count} | Download {count} | הורדת {count} |
| C: selectMonth | حدّد الكل | Select all | בחירת הכול |
| A+: downloadThese (count line, if Q5 = yes) | تحميلها | Download these | הורדת כולן |

Notes: zip file names stay Latin (`receipts-2026-09-01_2026-10-31.zip`). index.csv headers follow the profile's language (planner/builder; not a UI string here). Hebrew is a draft for MUT-686's reviewer. Period labels come from the date helper (أيلول–تشرين الأول 2026 / Sep–Oct 2026 / ספט׳–אוק׳ 2026).

---

## 8. Accessibility (9)
- Chips are buttons with `aria-haspopup="menu"` and `aria-expanded`; options are `menuitemradio`; the ✕ inside a chip is its own focusable control labelled "Remove Invoice date".
- Card checkbox: `role="checkbox"` + `aria-checked`, 44×44 target, visible on focus (not only hover). Selection mode announces the bar region; the count is a polite live region.
- Shift/Cmd-click have keyboard equivalents: Space toggles the focused card in selection mode, Shift+Space selects the range, Esc clears.
- List headers carry `aria-sort`. Dates and amounts are `<bdi>`; file names `dir="ltr"`; vendors `dir="auto"`.
- 375px: chips scroll in their own row (no page scroll), the bar wraps its notice under the actions, sheets fill the width.

## 9. Analytics mapping (shape events)
`receipts_filtered {filters}` on each filter change (csv of kinds: inv, inv_none, added, source, type, flagged, q) · `receipts_layout_changed {layout}` · `receipts_selected_downloaded {count, mode: ids|filter}` on an accepted mint · `receipts_zip_refused {reason: count|size|error}` · `receipt_preview_opened {type, has_thumb}` when a card opens.

## 10. Open product questions for Basel (recommended answer first)
1. **Layout:** A, B or C? → **A**.
2. **To-review receipts with no read date under an invoice-date filter:** excluded, reachable through "No date yet"? → **Yes** (shape Q2).
3. **Saved views:** URL only in v1? → **Yes** (shape Q3).
4. **Default layout:** grid for everyone (list remembered per device once chosen)? → **Yes** (B's thesis would make it list).
5. **"Download these N" without selecting** (C's idea) added to A's count line when a date filter is active? → **Yes**, it makes the handoff 3 clicks with no new surface; say no to keep A minimal.
6. **Selection on the phone-width portal:** same selection and zip as desktop? → **Yes** (decided as default here; listed because it adds a bar on a small screen).

## 11. For the moments-designer (after the pick)
Placeholders: `[D? still: existing empty-state scene]` on the empty and no-match states (expected reuse, no new art). Candidate moments: selection enter/exit (thumbnail scale + check fill), the bar rising, the zip's busy → done hand-off to the browser. No haptics/sound on the portal.
