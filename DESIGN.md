# MTB3A web design system

This file lists the parts the portal is built from, so a screen doesn't decide them again. Values live in `src/styles/brand/mutaba3a.tokens.json` (canonical), `src/styles/brand/mutaba3a-theme.css` (the `--m-*` primitives) and `src/styles/theme.css` (the semantic tokens components read). This file says what each one is **for** and adds no values. The phone app has the same kind of file at `mutaba3a-flutter/mutaba3a/DESIGN.md`, and the two should agree on meaning.

Started in MUT-417, seeded from `docs/brand/README.md`, the portal components (`src/hosted/components/`) and MUT-115's component map (design review DR10, `.claude/designs/mut-115-passkeys.md`).

**Scope.** Since MUT-445 (ADR-203) the web is two things: the **portal** (`hosted.html`, `src/hosted/**`), which is the app, and the **website** (`dist-web`: landing, privacy, terms in `src/pages/landing/**`). The local web app at `/app` and the desktop apps are retired. Parts of `COMPONENT_REGISTRY.md` that describe them (`src/components/drawers`, `layout`, `modals`) are history.

## Surface

- **Mode:** Operate for the portal. People come to it to record and check money, so scanning comes before expression: tables, rows and drawers, one accent, no decoration that doesn't carry meaning. The website is Present: it's allowed the display face, the hero rhythm (`--landing-section-pad*`) and the mock-ups.
- **Shell (MUT-426, ADR-195; MUT-1389, ADR-472):** a floating chrome over `<main>` (`src/hosted/shell/HostedShell.tsx`): the ✦ More corner (Reports is its first row, MUT-1661), the profile chip and the pill of destinations (`shell/destinations.ts`), and the You island (`shell/YouIsland.tsx`). The page reserves the chrome's room (`--hp-chrome-top`), so at rest nothing sits under it. Two handles: the **You island** is the person (an avatar; Account, Notifications, App, Help on the You page, `pages/you/`), the **profile chip** is the open profile and everything that belongs to it.
- **Sidebar frame (MUT-2540, ADR-757), with `portal_nav` on:** `shell/nav/PortalNav.tsx` and `nav.css`. A flat top bar (`--hp-nav-bar`, 64px; 56px narrow) and a 224px sidebar on `--bg` with `--border` hairlines, no glass. An entry is 40px: a 20px generated icon, the name in `--text-body`, a count as `.hp-count-badge`; the open one is `--accent-subtle` with `--on-accent-subtle`. Group names are `--text-label` in `--muted`. Below 900px the bottom bar holds the first places, + as a 52px `--accent-solid` circle, and All places (`.hp-nav-sheet`). A place without a drawing in the generated set shows none.
- **Waiting for you (MUT-2767, ADR-812), with `portal_nav` on:** `pages/waiting/`, `waiting.css`. The sections are a 17.5rem list (60px entries, `--radius-lg`, 2px `--border`; the open one `--accent-subtle` with a border in its own ink) beside one pane (`--surface`, `--border-control`, `--radius-card`). The pane's heading is 26px icon, `--text-headline`, count in mono, and sticks under the chrome; with rows ticked it turns `--accent-subtle` and holds Select all, the number, Clear and the mark. Rows are 60px with a divider: a 44px box, the name over its facts, the amount, the quiet mark (`btn-ghost`) and the main action (`btn-secondary`). A row the server refused has a 2px `--error` inset line. The older group sits on `--surface-2`. No colour per section: icon and title tell them apart.
- **Profile chip and its sheet (MUT-1389):** `● Rana Studio ▾` at the pill's start (`shell/ProfileChip.tsx`; at the start of the bottom bar on a phone). Glass like the pill (`hp-glass`), `--text-body` medium (`--text-label` on a phone), 44px tall (`--hp-chrome-object`), the profile's colour as a 10px dot (`ringColorOf`, `--profile-ring-1…6`), the name cut with an ellipsis; lit (`--text` on `--bg`) while its sheet is open; on the Glance it reads All profiles; hidden on the You pages and the operator console. Its sheet (`shell/ProfileSheet.tsx`, `?profiles=1`) is a popover under the chip on a desktop and a bottom sheet on a phone with a `--overlay` scrim; `--bg`, `--border-strong`, `--shadow-3`, You-page rows (`hp-you-row`) inside `hp-you-box` groups, one mark per profile (`hp-profile-mark`: `--text-micro` on `--surface-2`). It rises from the chip with the popover spring (`hp-popover-in`, `--duration-toggle`, `--ease-spring`; opacity only under reduced motion) and returns to it: Escape, a tap outside or the chip closes it and focus goes back to the chip. A dialog: focus goes in, Tab stays in, the arrow keys walk the profiles.
- **✦ Special corner and Income tabs (MUT-1430, ADR-486):** the pill is Home · Income · Expenses · Customers. Beside Reports sits the ✦ corner (`shell/SpecialCorner.tsx`, `.hp-special`): 44px (`--hp-chrome-object`), `--warning-subtle` ground with `--warning` ink (the butter pair, AA in `brand.test.ts`), icon `SpecialIcon` at 20px, a 2px `--warning` inset ring while open. Its menu is `.hp-special-menu`: `--bg`, `--border-strong`, `--shadow-3`, 340px, rows of 56px (a 36px butter icon disc, name `--text`, one line `--muted` at `--text-label`); a popover under the corner on a desktop that opens from the corner (160 ms, scale .96 and opacity; opacity only, 100 ms, under reduced motion), a bottom sheet under 760px with the `--overlay` scrim. Menu, not page: no route, `?special=1`. Income's tabs are `SectionTabs` (Owed · Invoices · Received · To issue · Documents); Firm is a row in the chip sheet's This profile.
- **Light and dark:** both, following the OS. ThemeToggle can force either with `<html data-theme>`. Every semantic token resolves in all four states; `brand.test.ts` checks this.
- **Drawer-first:** creating and editing happen in a drawer opened by a URL key (`?newIncome=`, `?changePassword=`, …), never on a "create page".

## Colour roles

Pick by role, never by hex. Components read `theme.css` tokens. `hosted.css` reaches for a `--m-*` primitive only for a pairing the semantic layer doesn't name: a chip's ground with its own ink, Reports' direction inks, or the floating chrome's glass. It never uses a colour literal (`brand.test.ts`'s literal guard).

| Role | Token(s) | Primitive | Used for |
|---|---|---|---|
| Canvas | `--bg` | `canvas` | the page, and drawer footers |
| Surface | `--surface`, `--surface-hover`, `--surface-2` | `surface`, `fieldBg` | drawers, cards, row groups; hover; the current row and fields |
| Text | `--text`, `--muted` / `--text-secondary` | `ink`, `ink2` | body text; secondary lines, hints, captions (`ink2` is 7:1 on every light ground) |
| Placeholder | `--placeholder` | 85% `ink2` toward `fieldBg` | input hints only: the one exemption from 7:1 (ADR-058), so a hint never reads as a typed value |
| Lines | `--border`, `--divider`, `--border-strong` | `line` | row-group borders, dividers between rows |
| Control edges | `--border-control`, `--border-control-hover` (`--input-border`, `.card`) | `line` mixed 40% / 20% with `ink2` | a field's and a card's boundary and a hovered field: 3:1 on `--bg`, `--surface` and `--input-bg` in light and dark (WCAG 1.4.11, asserted in `brand.test.ts`) |
| Accent (fill) | `--accent`, `--accent-solid` | `primary`, `primaryHover` | decoration and fills. A filled button is `--accent-solid` (`primaryHover`, 7.14:1 under cream) |
| Accent (text) | `--accent-text`, `--link` | `primaryHover` | links, text buttons (`.hp-link-button`), selected-tab labels. `--accent` as text is only 4.78:1, so never use it for text |
| Selected | `--accent-subtle` + `--on-accent-subtle` | `lavender` + `lavenderInk` | the selected nav item, chips, the open row, the saved-row tint |
| Success / money in | `--success`, `--success-subtle` | `mintInk`, `mint` | Paid, Filed, Ongoing chips; "above your usual" on Reports |
| Attention | `--warning`, `--warning-subtle` | `butterInk`, `butter` | Unpaid, a failed card payment (`.hp-banner-warning`); something to notice, not a failure |
| Error / danger | `--error`, `--error-subtle`, `--error-muted` | `roseInk`, `rose` | error banners, field errors, danger buttons and text actions (`.hp-danger`), Overdue |
| Info | `--info`, `--accent-2`, `--accent-2-subtle` | `lavenderInk`, `lavender` | info banners (`.hp-banner-info`) |
| On a filled status ink | `--on-status` | `canvas` | text on a danger button or a completed step: white fails once the inks turn light in dark mode |
| Focus | `--focus-ring`; `--focus-ring-on-fill` | `focus` | the inset ring on unfilled controls; filled buttons get the outer ring |
| Profile rings | `--profile-ring-1…6` | `ring1…6` | the profile chip's dot only (MUT-1389; the You island's ring moved with the profile), picked by a hash of the profile id (`ringColorOf`) |
| Logo plate | `--hp-logo-plate`, `--hp-logo-plate-edge` | `paperWhite`, `fieldBg`; dark: `ink`, `lavenderInk` | the circle under a profile's issuer logo (`ProfileLogo`): print logos are often PNGs with a clear ground, so they sit on paper in both themes, a softer cream in dark. The phone's `MLogoPlate` has the same values |
| Mark | `--mark-*` | `markDot`, `markLavender`, `markRose`, `markPeach` | the bloom loader only |

One colour, one meaning:
- Text on a lavender ground is `lavenderInk`, never purple (5.52:1).
- Rose means an error or money going the wrong way. On Reports (MUT-448, `.hp-glance-*`) "below your usual" and a negative business net are rose ink, always with words and the minus sign so colour never carries the meaning alone.
- Don't use mint for a warning or butter for an error.
- Peach is the phone's Malafat role and has no role on the web, so the portal doesn't use it as a UI colour. An illustration may use the brand palette as art: the welcome's nuqta (and its bullets) are peach, as on the phone (MUT-513). A group member's "kept" pill (`.hp-kept`) is the neutral badge pair (`--badge-neutral-bg` / `--badge-neutral-text`): it states a fact about the row and isn't a warning.
- Lavender means Personal on the phone, so a shared profile is never marked with a lavender pill. On Reports the shared cue is plain caption text (`.hp-glance-shared`: `--text-label`, `--muted`), as on the phone.

A state chip shows only a problem state (Overdue, Without receipt, To review); a healthy row carries its state as plain words. A row names its document as secondary text, in the glossary's official name (`docs/i18n/glossary.md`: Transaction invoice, Tax invoice, Tax invoice/receipt, Credit note), and accountant-register words (Receivables, Payables, Debit, Credit) appear only on accountant surfaces: the desk, the ledger, accountant PDFs.

Status chips use `Badge` (`src/components/ui/Badge.tsx`, `.badge-paid` / `-unpaid` / `-overdue` / `-neutral` / `-success` / `-warning` / `-error` / `-info` / `-accent`), or a portal chip class that pairs one ground with its own ink (`.hp-receipt-chip-*`, `.hp-group-chip-*`).

## Type

Three faces, from `src/styles/brand/fonts.css`, bundled and served unmodified (see the Thmanyah licence in `docs/brand/README.md`):
- **Thmanyah Sans** (`--font-en` / `--font-ar`): body and UI in both scripts.
- **Thmanyah Serif Display 700** (`--font-heading`): headings and titles.
- **IBM Plex Mono** (`--font-mono`, or `.num` / `[data-numeric]`): amounts and figures, with tabular numerals. Thmanyah has no ₪ and no `tnum`. Words never go in Plex: it has no Arabic, so the stack falls back to Thmanyah Sans as a safety net, not a licence.

| Token | Size / weight | Where |
|---|---|---|
| `--text-display` | 56 / 700 | the website hero only |
| `--text-title` | 32 / 700 | marketing titles: the `.h1`, `.h2` classes (landing, legal, help) |
| `--text-headline` | 20 / 700 | the app's page and section titles (`h1`, `h2` elements); marketing's `.h3`, `.h4`; a confirm's heading |
| `--text-body` | 16 / 400 | body, banners, drawer titles (semibold); never smaller for body text |
| `--text-figure` | 40 / 500, mono | hero figures; `--text-figure-fluid` scales it down to a 375 px phone (Reports) |
| `--text-label` | 13 / 400 | small words: secondary lines, hints, the "or" divider, text buttons |
| `--text-micro` | 11 / 500 | counters, step dots and pills such as `.hp-kept`; never body copy |

**One heading scale, two steps** (MUT-943). Marketing uses the `.h1`–`.h6` classes (theme.css): title 32, headline 20, body 16 for h1/h2, h3/h4, h5/h6. The app's bare `h1`–`h6` elements (index.css) are the same scale one step down: h1/h2 headline 20, h3–h6 body 16, for dense screens. Every heading is weight 700 (`--weight-bold`), the only heading weight the Thmanyah files ship; never `--weight-semibold` on a heading, it computes 600 and draws 700. A new heading takes a role from this table, never a size between steps.

Thmanyah ships 400/500/700 and Plex 400/500, so `--weight-semibold` (600) renders with the Bold file; `font-synthesis-weight: none` stops a fake bold. Legacy `.text-xs`…`.text-2xl` map onto this scale; don't add sizes between steps.

Spacing is `--space-*` (N × 4px, from the token file's one scale, MUT-165); radii are `--radius-xs` 4, `sm` 12, `md` 14, `lg` 18, `card` 24, `hero` 28, `pill`.

## Components

### Drawers and their footers

- **Drawer:** `Drawer` (`src/hosted/components/Drawer.tsx`) on the shared `DrawerFrame` (`src/components/ui/drawer/DrawerFrame.tsx`). It's a `role="dialog"` `aria-modal` named by its title, 480px (`--drawer-width`) capped at the viewport. It springs in from the inline end, follows a drag, traps focus and closes on Escape, ✕ or the overlay. `readOnly` (MUT-361) keeps the drawer open for reading, adds the lock note and drops the footer.
- **Mounting:** a page or the shell mounts it from a URL key (`shell/ProfileDrawers.tsx`, `shell/AccountDrawers.tsx`, `IncomeDrawerHost.tsx`). Its `go()` merges keys into the URL rather than replacing it.
- **Footer:** `footer` holds the actions, on `--bg` above a 1px line. Layout:
  - `drawer-footer-right` holds Cancel (`Button variant="secondary"`) then the primary action (`Button`, primary). Example: `ChangePasswordDrawer.tsx`.
  - `drawer-footer-left` holds a record's Delete (`Button variant="danger"`), on edit only. Example: `ExpenseDrawer.tsx`.
  - The primary submits the drawer's `<form>` by `form={FORM_ID}`. While it saves it is busy (`aria-busy` / `isLoading`, `keepLabelWhileLoading` where the label must stay), never removed.
- **Wide drawer (MUT-509):** `Drawer size="wide"` (class `hp-drawer-wide`, `--drawer-width: 1040px`, still capped at the viewport) is only for a preview or an original beside a form: Income › Invoices' `InvoiceReviewDrawer` (the original beside its form, the `hp-receipt-review` grid) and Branding › Documents' `PageLayoutDrawer` (MUT-2107: the real PDF beside the page and font controls, the `hp-pl` grid). Under 760 px the preview or original stacks on top.
- **Document panel (MUT-1593):** `Drawer size="document"` (class `hp-drawer-document`, `--drawer-width: 760px`, still capped at the viewport) is a document beside its list: Income > Documents and a client's Documents tab open the issued document (the same view as its deep-link page, one column, rail first) in it, with the URL's `doc` key; opening pushes one history entry so Back closes it. Previous / Next and the up and down arrows move through the list's rows without closing.
- **Panes inside a drawer:** a drawer that needs a second step swaps its body (`CorrectionPane.tsx` in `RedateDrawer`) rather than opening a drawer on a drawer.

### The banner slot

- **Banner:** one slot at the **top of the drawer body** (or of the page), `.hp-banner` plus a tone and its icon:
  - `.hp-banner-error` with `AlertIcon`, `role="alert"`;
  - `.hp-banner-info` with `InfoIcon`, `role="note"`;
  - `.hp-banner-warning` (the lapse gate, `LapseGate.tsx`);
  - `.hp-banner-ok`.
  The drawer's profile forms use `ProfileBanner` (`src/hosted/components/ProfileBanner.tsx`). Elsewhere the markup is inline (`ChangePasswordDrawer.tsx`, `PasskeysDrawer.tsx`).
- It holds what went wrong with the whole submit ("current password is wrong", "unreachable") and stays until the next submit or until it's resolved. It is never a toast. A field's own error goes under the field (`form-group`). The one placed exception is a step-up prompt that belongs with its action: Passkeys' password field sits above the footer (MUT-115 DR6).
- **Different from the phone, on purpose:** the phone's banner sits just above its pinned primary action, because the keyboard lifts that action into view. A portal drawer's footer sits outside the scrolling body, so its banner goes at the top of the body, where it is read first. Both are announced (`role="alert"`). Decided 2026-10-27 (MUT-417).
- **Page notices:** one-time or dismissible notes at the top of `<main>` reuse the same classes: `UsagePrompt`, `FirmOnBanner`, `PasskeySuggestion`. The trial is one quiet line (`.hp-trial-line`), not a box (MUT-426 D4).

### Toasts

- **Toast:** `ToastProvider` / `useToast` (`src/hosted/components/Toast.tsx`). It shows one message at a time for 6s and holds while hovered or focused.
  - `show(message)` is the error tone, `role="alert"`, for a failure the person should act on that isn't tied to a form (sign-out, a download).
  - `show(message, { tone: 'info' })` is polite, for the outcome of something already gone from screen ("Passkey removed").
  - `action` adds one text button (Undo).
  - `icon` replaces the tone's icon (`SaveFeedbackIcon` on a save).
  - **Placement:** bottom end of the screen. While a drawer is open the toast moves to the other side (inline-start), and on a phone under the drawer header, so it never covers the drawer's footer and Save. It stays above the drawer overlay, so an Undo stays pressable.
  - `drain` adds the 60 × 3 drain bar (`--accent` on `--border`) that empties over the 6 s; use it on an Undo whose window matters (turning off a statement link, MUT-665). Hidden under reduced motion.
- **After a save:** `SavedNotice` (`src/hosted/components/SavedNotice.tsx`) says "Expense saved · Show" when the row isn't on screen. When it is, the row tints (`.row-flash`, `useSavedFlashRows`). Don't add a second "saved" toast.

### Destructive confirm

- **In place, never `window.confirm`** (MUT-115 DR7). Use `InPlaceConfirm` with `useConfirmStep` (`src/hosted/components/InPlaceConfirm.tsx`), which already implements the rules below. The control that deletes turns its row or section into a confirm state. The state has a sentence that names the thing and the consequence, with numbers when there are any ("3 expenses will become uncategorized"), then Cancel (`Button variant="secondary"`, focused) and the action (`Button variant="danger"`). Escape cancels the confirm before it can close the drawer. Cancelling returns focus to the control that opened it.
- **Recipes:**
  - in a drawer footer: the footer's Delete turns the whole footer into `InPlaceConfirm` (`ExpenseDrawer.tsx`, `ConversionDrawer.tsx`);
  - in a row: `.hp-passkey-confirm`, a `role="group"` labelled by its sentence (`PasskeysDrawer.tsx`, `PasskeyRow`);
  - in a section: `.hp-confirm`, an `h3` plus a body (`GroupDrawer.tsx`, `ProfileOwnersSection.tsx`, `ProfileEditForm.tsx`'s type change);
  - in a pane: `CorrectionPane.tsx` (a reason is required and the danger button submits).
- **Blocking dialog:** `BlockingDialog` (`src/components/ui/BlockingDialog.tsx`) is only for something that must be answered before anything else (terms that changed mid-session, MUT-346). It isn't a confirm.
- The portal has no `window.confirm` left (MUT-417 moved the expense and conversion deletes in place). Don't add one.

### List rows

- **Data lists:** `HostedTable` (`src/hosted/components/HostedTable.tsx`) on `Table.css`. It takes pre-shaped rows and opens a row by a `row-link` button in its `linkColumn`. `canOpen` turns that off per row, and `stickyEnd` pins the row actions on a narrow window. Below 760px each row stacks (MUT-823): give columns a `phone` slot (`title`, `amount`, `detail`, `lead`, `action`, `hide`); title and amount on the first line, then the date and only what asks for something (late, due), never "paid". States come from `QueryView`: `Skeleton`, `Empty` (with an action), `Unreachable` (Retry) and `CrashCard`.
- **Settings-style rows:** `RowGroup` plus `RowButton` / `RowLink` / `RowNavLink` / `RowSwitch` / `RowNote` (`src/hosted/components/YouRows.tsx`). Rows are full width, at least 44px, and grouped in one bordered box with `--divider` lines; no per-row cards or shadows. `tone="action"` is an accent-text row such as "New profile", and `tone="danger"` a destructive one. `inert` keeps a row focusable so it can say why it does nothing. `current` marks the row you're on. A row that goes one level in ends in a bidi-mirrored ›.
- **Rows with their own actions:** the row's name and meta come first. Then come text buttons (`.hp-link-button`, danger ones with `.hp-danger`), always visible and at least 44px tall, never only on hover. They wrap under the meta line at 375 px. Recipes: `.hp-passkey-row` (`PasskeysDrawer.tsx`), `.hp-profile-row` (`ProfilesManageDrawer.tsx`, `ProfileOwnersSection.tsx`). Reuse one of these before making a third.
- **Names in a row:** `dir="auto"`, one line with an ellipsis where the row is a choice (`.hp-profile-row-name`), wrapping anywhere where it's the subject (`.hp-passkey-name`).

### Bucket rows (MUT-1652, MUT-1650 option A)

- **What:** a document-first list (Expenses on a business profile, Income › Documents) shows documented money only. What has no document and was marked so (No receipt, Not for invoice) is one **bucket row**, the list's last, for the same period: `BucketRow` (`src/hosted/components/documentFirst/`).
- **Look:** like the list's own rows. An empty thumbnail with a dashed `--border-strong` edge and the receipt (or tax invoice) icon in `--muted`; the name (`«بلا إيصال»` / Without receipt / `«ללא קבלה»`, or Without document) in 600 weight; the count as a `--text-label` `--muted` line; the totals stacked one per currency at the inline end (ADR-004: never summed, never converted); a › that mirrors in RTL. On `--surface` with a `--border` box, at least 56 px tall, hover `--surface-hover`.
- **Hidden** when the bucket is empty, on a personal profile, and wherever the server does not offer it (404/403).
- **Opens a drawer from a URL key** (`?withoutReceipt=1`, `?withoutDocument=1`), never a page: `BucketDrawer`. A currency switch (`SegmentedTabs`, codes) only with more than one currency; the chosen currency's total in `--text-title` with its count; By category as `CategoryBars` with % (expenses only); then the rows (`BucketItem`) with their text buttons always visible: Attach receipt / Needs a receipt, or Attach invoice / Needs a document.
- **Month action:** Needs receipt's month heading carries a text button, No receipt for this month (`.hp-needs-month-head`), with one Undo toast for the whole month.
- **Desk:** an accountant sees the same totals and `CategoryBars` in the client book's side (`ClientWithoutReceipt`), never the rows (ADR-258).
- **Marked Owed / Received:** a neutral `Badge` «بلا مستند» / No document / «ללא מסמך» with Needs a document beside it (`NotForInvoiceAction`).
- **Home shows a bucket's money only behind the reveal (ADR-641, MUT-2146).** The business Home (MUT-2145, layout A "Lane and page") is a 348 px lane (Issue document, Record without document, then receipt and statement actions; sticky, and lower than the top bar when taller than the window so its foot shows) beside a page: Needs you in two boxes (the review groups, then one line per other kind), Recent documents and Recent customers side by side. One column in a phone browser; a section with nothing is not drawn and a failed one is one row with Try again. The one amount on it is This month (income and expenses, per currency, never added): covered and opaque until Show, its figures read only then and out of the page and the cache on Hide, Escape, leaving or the window going to the background; a cover and a figure share one size, only opacity changes, never blur; reduced motion is one 150 ms cross-fade. Staff who cannot read income or expenses and a new business get no block.

### The "or" divider

- **Divider:** `.hp-divider` (`src/hosted/hosted.css`, MUT-115 DR1). A `--text-label` word between two `--border` rules, in `--muted`. Its only use today is between the password form and "Sign in with a passkey" (`src/hosted/pages/auth/SignInPage.tsx`). It isn't rendered when the second way in isn't offered (no passkey support).

### Consent checkboxes (MUT-2319)

- **Component:** `ConsentBoxes` (`src/hosted/components/ConsentBoxes.tsx`): native checkboxes in `.hp-check-row` rows inside `.hp-field`, as the setup page's terms box. Required box: `aria-invalid` and `.hp-field-error` with `aria-describedby` when missing. The button it gates stays focusable (`aria-disabled`, dimmed by the global rule) so a tap can explain.

### Icons

- **Portal icons:** `src/hosted/components/Icons.tsx`: `InfoIcon`, `AlertIcon`, `LockIcon`, `ChartIcon` (Reports), `PasskeyIcon`. They're inline SVG in `currentColor`, `aria-hidden`, and the control carries the label.
- **The generated set:** `src/components/icons/generated/`, produced by `npm run icons:generate` from `assets/icons/source/*.svg` and never hand-edited. New icons come from here (`assets/icons/README.md`). The portal doesn't use it yet except through `SaveFeedbackIcon`; moving `Icons.tsx` onto it is open.
- **Direction:** an icon that points (chevrons, back, ›) mirrors in RTL. A mark or symbol (the passkey mark, the brand mark, a lock) never does.
- **Loading:** `BrandLoader` (`src/components/brand/BrandLoader.tsx`) is the loader for a wait on a page or boot screen, and lists use `Skeleton`. A busy button shows its own small spinner (`Button isLoading`, or `btn-spinner hp-inline-spinner` on the sign-in pages) and never a second loader beside it. The brand mark is `BrandMark`, and the name in running text is plain "MTB3A" / متابعة (`docs/brand/wordmark/README.md`).

### Scenes

- **Scene:** `Scene` (`src/hosted/components/Scene.tsx`, MUT-561) draws a brand illustration from Claude Design on a page: an empty state, a done pane. The art comes from `assets/illustrations/source/*.svg` through `npm run illustrations:generate`; its three colours become `--m-field-bg`, `--m-primary` and `--m-peach-strong`, so dark mode needs no second drawing, and any other colour fails the generator. It is `aria-hidden`: the copy beside it carries the meaning.
- **Direction (2026-11-27):** a scene with a reading direction ships a second drawing from Claude Design, `<name>-rtl.svg`. In an RTL document `Scene` shows it, and the plain art otherwise; a scene drawn without direction shows the same art in both. Never mirror a scene with CSS (`scaleX(-1)`). Pages pass the plain name only; `-rtl` is never a scene name.
- **Size:** `size` is the width in px and the height keeps the art's aspect ratio. Scenes are drawn at 160×160 (square) or 120×96 (5:4: the inline spots, pilot steps, milestones); without `size` a scene shows at its drawn size.
- A scene a plan names before it is drawn renders the `empty-state` art until its SVG lands. `motion="drop-in"` is the empty states' one-shot (the nuqta drops in, under a second); reduced motion shows the final frame.
- **Scene motion** (gift month, plan upgraded, hand-over, pilot sheet, milestones, activating, claim code, usage meter, undo toast, autofill) is specified in `docs/design/motion/2026-11-27/` (one folder per moment: spec, key frames, still). Celebrations may use `--ease-overshoot`; everything else `--ease-spring`. Under reduced motion show the moment's still. Built so far: `motion-claim-code` (`CodeReveal`) and `motion-activating` (`ActivatingMotion`, MUT-770). A motion on one SVG part that moves on two curves splits them over `translate` and `transform` (and `scale`), each with its own keyframes.
- **Guides, Get started and help-centre motion** (step done, progress fill, card hide, prompt in and out, prompt to guide, guide step change, all-done, website entrance) is specified in `docs/design/motion/2026-11-27-guides/` in the same layout; the scenes are `guide-*` (the Tax Authority, Claude, Scan, bank-text, accountant and, from MUT-785, invoice guides), `getstarted-done` and `help-*`. A guide step is drawn 160×160 with its subject in the central 120×96, so the portal's list (about 120×96) and the phone's one-step view (160×160) use one file. Built so far: the website entrance, in the portal's guide viewer (MUT-674); the rest is not built yet (epics MUT-672 and MUT-690).
- **A guide** is a drawer by URL key (`?guide=<id>`, any page, signed in or out): `GuideDrawer` on `Drawer`, opened by `GuideButton` (`hp-link-button` with `GuideIcon`) on the feature's own screen. Body: the hero scene (120 wide), the lead, an ordered list of steps (number, text, scene at 120 wide), the note (`role="note"`, `hp-banner-info` colours), the official source (new tab, `rel="noopener noreferrer"`), then what to do if it goes wrong (`ifStuck`, a plain paragraph) and Need help? (mail). Footer: one primary button, Done, which closes and counts the guide finished; ✕, Escape and the overlay close and count nothing. A `GuideButton` is a link-button with the guide icon beside the screen's primary action, never itself a primary button, and it appears only where the person can do what the guide teaches (the Tax Authority guide's button is beside Connect, not on a plan without the connection). It may open over a page drawer (the issue drawer): closing the guide returns to the page drawer as it was. The hero, the lead and the first step rise once on opening (14 px, 50 ms apart, opacity from .35; no blur, since the title sits in the drawer header); reduced motion shows the still.
- **Get started** (MUT-676, ADR-345) is a card above Home's lanes on Receipts & to-dos (`GetStartedCard`): a head with `GetStartedIcon`, the title, `n / total` (`--text-micro`, mono, in a `<bdi>`) and a Hide text button; a 4 px bar (`--accent` on `--surface-2`, `role="progressbar"`); then `RowButton` rows (`GetStartedRows`) with a check dot (`--success`, `--on-status` ink when done), the step name (a finished one also says Done to a screen reader) and a mirrored ›. The same rows are You › Get started, a fourth You part offered when the person has steps. No money, no explainer line; it goes when every step is done or it is hidden. Its motion (step done, progress fill, hide) is specified in `docs/design/motion/2026-11-27-guides/` and not built.
- **A code to read out:** `CodeReveal` (MUT-770, DR-8): Plex Mono at `--text-figure-fluid` on the field ground, LTR in both languages, grouped 3 and 3, heard digit by digit, with Copy. Shown once, with no confirm on close.

### Counts on the pill and subtabs (MUT-1818)
- The accountant desk's pill is Client books · Messages · My books. A count is `.hp-count-badge`: `--accent` ground, `--on-accent` ink, `--text-micro` 500, 20px tall, `--radius-pill`, `--space-2` from the label (inline-start), digits tabular; nothing at 0, `99+` over 99. The lit entry is the page's (`aria-current="page"`); the link's name carries the count («Messages, 3 Unread»). The same chip counts the Messages page's Conversations (unread) and Scheduled subtabs.

### Sharing page

- **A profile's settings page** (`/p/<work>/profiles/<id>`, MUT-1657, ADR-499): `.hp-settings` grid like Settings, list on the start side (back link, `ProfileLogo` + the name as h1 + its mark, then `RowNavLink`s), the section in the pane; at 760 px the list is the page and a section shows the profile name above its title and as the back link. Sections embed their former pages (`embedded`) and forms (`place="page"`); actions sit in `.hp-page-actions`, never in a drawer footer. Sharing is now its Accountant section.
- **One profile's Sharing page** (`/p/:id/you/sharing`, MUT-561 layout B): a back link to You › Profiles, the title and a one-line scope note, then two columns (Accountants, Links with a PIN) that become one at 760 px. Each column has its own `QueryView`, so one failing never blanks the other. Rows follow `.hp-profile-row` with one visible action each; Stop, Cancel and Turn off confirm in place (`InPlaceConfirm appearance="row"`). Invite and Create link open side drawers by URL key. The four access points are always `AccessScopeList`.

### Press feedback

Every `Button` presses already. Add `press` to any other control that acts (a row button, the drawer's ✕, a text button). Don't add it to tabs or links in running text. `pressFeedback.test.tsx` checks every portal button.

## RTL and 375 px

- **Direction** comes from `<html dir>` (set by the i18n provider) and `dir` attributes only, never from a `:lang()` rule (`direction.test.ts`, MUT-109). Arabic is the default until a person chooses (ADR-077).
- **Layout:** use logical properties only (`margin-inline-start`, `inset-inline-end`, `text-align: start`). Every `hp-` class is written this way, so Arabic mirrors without overrides. A physical rule needs a `[dir="rtl"]` twin and a reason (the drawer edge, the row-flash rail).
- **Amounts** are a plain `<bdi>` (`DecimalAmount`, `src/hosted/format/DecimalAmount.tsx`). Never put `dir="ltr"` on an amount: it flips the sign and symbol.
- **Values that are always left-to-right** take `dir="ltr"` and keep their place: email addresses, timezone ids, codes, a `CopyField` value. **People's text** (names, notes) takes `dir="auto"`.
- **Dates and numbers** go through `Intl` in the reader's language (`format/dates.ts`, `formatDecimal`), with Western digits. Arabic months are the Levantine names (كانون الثاني, not يناير): always `getLocale(language)`, never a hand-written `'ar'` (MUT-587, ADR-253).
- **375 px:** the portal must work at 375 px wide with no horizontal scroll:
  - the drawer fills the screen (`max-width: 100%`, MUT-357; `drawerFit.test.ts`, `@portal.direction.drawer-phone-*`);
  - row actions wrap under their text;
  - button rows stack (`.hp-locked-actions` at ≤ 480px);
  - hero figures use `--text-figure-fluid`;
  - tables pin their actions with `stickyEnd`.

  The portal's breakpoints are 760px (chrome and layout) and 480px / 400px (stacking). Don't add a breakpoint without a reason in a comment.
- **Targets:** at least 44px for anything you tap (rows, text buttons in rows, the chrome's objects, `--hp-chrome-object`).
- **Motion:** every animation has a reduced-motion form: a 150ms fade or nothing (the motion tokens in `theme.css` zero themselves).

## Copy

Use utility language: orientation, status, action. Arabic mirrors the English and is checked in RTL. Every string goes through an i18n key in `src/lib/i18n/translations/{en,ar}/`. "Malafat" stays in Latin script inside Arabic text.

### Bills (MUT-309, ADR-361)

- **Where:** Spent › Bills (the last Expenses tab, firm profiles that read bills), the bill drawer (`?bill=`, panes `billPane=pay|edit`), Review receipt's Expense · Bill switch, We owe beside Owed to us on Owed, Bills due on Home.
- **State pills** use `Badge` through `BillStatusBadge`: overdue = `overdue` (rose, "10 days late"), due today or within seven days = `warning` (butter), partly paid = `neutral`, paid = `paid` (mint); an unpaid bill due later has none. Never peach (D3 overrides DR7 here).
- **Money:** one currency at a time (`MoneyStrip`, a switch when there are more); Home's group names vendors and days only.
- **Reverse** confirms in the payment's row with a required reason; **Delete** is the footer's confirm, offered only while nothing is paid.

### VAT period (MUT-783)

- **State chips** use `Badge` with the state's glyph beside the word (`VatBadge`): waiting for client = neutral, client sent = info, confirmed = success, more needed = warning (a notice, never the error colour). The word is the meaning; colour and glyph only help.
- **Where:** a VAT column on the desk's table (a button that opens the drawer, `?vat=<profileId>`), filter chips with a count per state, and one group in home's Waiting lane. The drawer swaps panes (Ask for more with its note) instead of opening a drawer on a drawer; Confirm and Ask for more are the footer's actions.
- **Art:** the scenes and icons are Claude Design's (2026-11-28, `docs/design/vat-period/`); the ones that point (`receipts-sent`, `more-needed`, the client-sent and ask-more icons) ship a mirrored drawing for Arabic.
- **No money, no explainer line:** the group says the period, the filing day (none for a yearly period) and one action.


### Invoices issued elsewhere (MUT-509)

- **Where:** Income's tabs (`SectionTabs`: Owed · Invoices · N), only where the inbox serves the profile. A drop strip (Choose files stays on a phone), one upload row per file (progress bar `hp-progress` at 4 px, failure text `--error`), the view switch (`SegmentedTabs`), filter chips with counts (the desk's `hp-chip`), the sheet (`HostedTable`), the sticky approve bar, the wide review drawer.
- **Sheet:** cells are text buttons until edited; a day of walk-ins is one total row (`--surface-2`) with its receipts under it while open; a refused row is tinted `--error-subtle` and says its reason under the action. VAT and As fold away under 1100 px, the date under 760 px; the page never scrolls sideways.
- **Review:** each field read and not changed says «From the invoice» (muted); a new client is a `hp-chip` «New», created only with the approval. One banner at a time: refusal, duplicate (warning), bill to you (info), still reading (status).
- **No AI wording,** no totals beyond the row's own and the day's, no explainer lines.
- **Invoicing setup, «We issue invoices in another system» (MUT-1296):** the first group on a Business profile's invoicing setup, a `RowGroup` «Invoices» with one `RowSwitch` (inert for non-owners, a failure line under it, no explainer); the same row under Country on signup's business screen and under the type in New profile (Business only). While on, the page drops the intro and the letterhead steps, Income's tabs put Invoices · N first, and Home's «Invoices to review · N» (`HomeGroup`, no amounts) takes To issue's place.

### Reminder voice (MUT-602)

Every reminder, notification, reminder mail and in-app offer of MUT-601 reads like a helpful colleague, not an app asking for attention. The deck is `docs/reminders/copy-deck.md` (mini-crm); the keys are `hosted.reminders|rhythm|period|invite|backoff|checkin|mailPrefs|tips` in `src/hosted/i18n/{ar,en}.json` and `reminders*` in the phone ARB files.

- **Lead with the person's fact, not with MTB3A.** Something specific every time: a count, a period, a date. One action.
- **Never:** exclamation marks, emoji, urgency or scarcity words (hurry, last chance, only), guilt ("you forgot", "you haven't", لم تسجّل), "we miss you", praise for a finished period (a plain confirmation: "Sept–Oct is complete").
- **Offer, don't ask what was missed:** "Anything to log from today?", never "did you register everything?".
- **Limits:** title at most 40 characters, body at most 100, in both languages, measured with the longest period and date a caller passes. Subjects of mails at most 60.
- **Arabic first**, written natively, English written natively, neither translated from the other. Levantine month names (MUT-587); Owed (المستحق), Unsorted and Receipts as in the glossary. Counts come from a plural template (ar: 1, 2 dual, 3 to 10, 11+); a verb never has to agree with the count, so put the count in a noun phrase.
- **2 to 3 variants per notification kind** (`v1..v3`) so two in a row never read the same.
- **Lock screen:** counts, periods, dates, weekdays only; never a client, a person's name or an amount. With App Lock on: "MTB3A · A reminder about your books", no counts.
- **Firm profiles** use a restrained register ("Period Sept–Oct · 4 entries without a receipt · due 15 Nov"), no "you" phrasing, no check-in.
- **Stale numbers (older than 48 h)** use the count-free variant.
- **Minimal copy:** no explainer clause ("MTB3A uses this only to…", "twice a week at most, never at night"); the rhythm and the cap are behaviour, not text.
- **Enforced** by `reminderCopy.test.ts` (portal) and `reminder_copy_test.dart` (phone): length, `!`, emoji, banned phrases, variants per kind, lock-screen placeholders.
- No reminder ships before Basel signs the deck off in a comment on MUT-602.

- **Add lane (MUT-2090):** Home's Add lane is cards, one purpose line each. Issue document is the only filled button on the page (MUT-2145's lead card); every action in the lane is `Button variant="tonal"` (due or late) or `secondary` (quiet). A statement row reads "Isracard •••• 4821" through `AccountName`, a line under it (Due 10 Dec, Next 12 Jan), a `Late` badge only when the server says LATE, and a tonal Add. The day of the month is chosen in place (Automatic, then 1-28).
- **Ledger (MUT-1288):** the accountant's books (`hp-gl-*`). Reports are `SectionTabs` under the book's own switch, one level down. Codes and amounts are mono and tabular; Debit comes before Credit from the start side in every language. A credit balance carries the word, never a minus. Rose only for a difference, butter only for held events and an old rate; balanced books say nothing. Drills are panes of one document drawer.
