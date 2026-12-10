# MUT-1530 research: phone and iPad navigation per profile kind

epic-ops planner, 2026-12-09. Round: MUT-1531 (personal bar), MUT-1532 (per-page profile switcher),
MUT-1533 (remove the 3-dots menu), MUT-1536 (Income, Expenses, Customers pages; Last saved strip).
Builds on `../nav-shell/research.md` (the In/Out binder split, MUT-1404) and does not repeat it.
Nothing below was re-checked on a live page today; it comes from the planner's knowledge of these
products and is marked *(not verified live)*. Only patterns are taken, never text or art.

## The person's life

- **Owner with two hats.** Most phone users have a personal profile (built in) and one business.
  They log on the move: a taxi, a coffee with a client, a payment on WhatsApp. Capture is home; the
  profile is a per-entry choice that resets to the default on every return (MUT-629, Basel 2026-11-20).
- **Personal-only people** (salary earners using MTB3A for household spending) never issue, never
  have customers. Today their bar offers Customers, which lands on the entries feed, and an empty or
  half-empty 3-dots menu: two doors that lead nowhere.
- **Where do I stand on *this* business?** comes later, on a page: Income (who owes me), Expenses
  (what is waiting for review), Customers. They expect the page to be about the profile they were
  just recording for, and to see which one it is without guessing.
- **Cross-profile by design**: Reports, the Unsorted inbox, reminders and the accountant desk stay
  across all profiles (Basel 2026-12-09). The receipts badge counts every profile (D3, 2026-11-20).

## Similar apps

| App | How it handles accounts/profiles in navigation | Take / avoid |
|---|---|---|
| Revolut (Personal + Business) *(not verified live)* | Separate account switch at the avatar; the whole tab bar changes per account (Business gets Payments/Cards/Team; Personal gets Invest, Crypto, etc.). | Take: the bar shows only what the current account can do. Avoid: a full app-mode switch; our profile is per entry, not an app mode. |
| PayPal (personal vs business) *(not verified live)* | Business accounts get Invoicing as a top action; personal accounts never see it. | Take: issuing appears only where it applies, not greyed. |
| Monzo (personal, joint, business) *(not verified live)* | A horizontal account switcher at the top of Home; each list carries its account in its header. | Take: the list says whose it is in its header. Avoid: a switcher that also changes unrelated pages. |
| Apple Wallet / Apple Card family *(not verified live)* | One card in front at a time; the page title is the card. | Take: the page is about one thing, named at the top. |
| QuickBooks (company switcher) *(not verified live)* | Company switch inside the gear menu, global for the whole app. | Avoid: one global current company: wrong for us (Basel: no single global profile). |
| Wise (personal + business profiles) *(not verified live)* | Avatar switches profile; the home bar adapts; recent activity sits on Home as a list with "See all". | Take: recent activity as a peek on Home with a pull-to-see-all, like our Last saved strip. |
| Apple Maps / Music (sheet over a main surface) *(not verified live)* | A persistent mini sheet (detents: peek, medium, large) over the main surface. | Take: the Last saved strip as a sheet's peek detent that grows on drag, not a new page. |
| Morning (Green Invoice) *(not verified live)* | "New document" is the primary action of the income area. | Take: Issue document as Income's primary action on business profiles. |

## Content

- Page titles are the bar words: الدخل / Income / הכנסות, المصاريف / Expenses / הוצאות,
  الزبائن / Customers / לקוחות. The bar item formerly "Special features" is المزيد / More / עוד (MUT-1535).
- The switcher shows the profile's own name and its role dot (DESIGN.md roles: personal primary,
  business secondary, firm tertiary). No "Viewing:" prefix: the name is enough.
- Last saved: «آخر ما حُفظ» / "Last saved" / «נשמר לאחרונה», then the entry itself (amount, what, profile, time).
- Ways to log already holds Receipts by email (`ReceiptEmailTile`, MUT-1348 D11); the menu row is a duplicate entry point.

## Steal / avoid

1. **Steal: the bar shows only what this profile can do** (Revolut, PayPal). Personal: no Customers,
   no issuing; nothing greyed.
2. **Steal: the page names whose list it is, in its header** (Monzo, Wallet). One shared pill on
   every profile-dependent page.
3. **Steal: a peek that grows into a sheet** (Maps, Music, Wise) for the entries feed on Capture.
4. **Steal: issuing as Income's primary action** (Morning, PayPal business).
5. **Avoid: one global current profile** (QuickBooks): Basel ruled it out.
6. **Avoid: an overflow menu as a junk drawer** (today's 3-dots): every item gets a named home.
7. **Avoid: a switcher that silently changes another page's profile**: each page keeps its own pick.

## Usage

PostHog, project Mutaba3a (304889), 2026-11-09 to 2026-12-09, with the default test-account filter
applied (it removed nothing). There are 11 phone people in all, and the counts below come from one
person (Basel), so they inform the plan but don't decide it.

| Event | Events / people | Reading |
|---|---|---|
| `nav_bar_opened` | income 3, expenses 4, customers 6 / 1 | Customers is the most-tapped bar item, which matches the bug where it lands on the feed |
| `special_sheet_opened` | 4 / 1 | |
| `receipt_email_sheet_opened` by `from` | menu 6, strip 4, settings 3 / 3 people (10 phone, 3 web) | the 3-dots menu is the most-used way into email today, so its new home in Ways to log needs a `from` value, and the strip stays |
| `invoice_inbox_opened` | not in the taxonomy | it was never received: check it is still in events.json and fired (MUT-1533 plan) |
| any profile-kind property | none | no event carries profile kind; add `profile_kind` to the new events |
