# MTB3A: what the landing should now say (as of 2026-11-29)

## Live today (portal web-v0.5.0, API 0.22.0, phone 0.2.1 live)
- Log money in seconds on the phone (keypad, widget, Siri); the same numbers in the portal.
- Clients: one page per client (what you did, what they owe, when they last paid); Record payment in two taps; owed and overdue per currency.
- Receipts read for you: photo on the phone or photo/PDF in the portal; vendor, date, amount, currency filled in (Hebrew shekel receipts too).
- Invoicing: tax invoices, receipts, tax invoice-receipts, credit notes (incl. on a paid invoice), payment requests; PDFs in Hebrew, Arabic or English; per-client "how I issue documents"; profile logo on documents. Free Starter includes 3 documents a month.
- Every business its own profile, switch in one tap; personal profile kept apart.
- Multi-currency, original amount kept; USD, ILS, EUR, JOD.
- Share with your accountant: invite read-only, PIN-protected share links, end access any time. (Owner side only.)
- Plans: free Starter (1 business + personal, 3 documents + 12 scans a month, no card), then Solo, Business, Firm.
- Two-step sign-in (authenticator app or email code, recovery codes); passkeys; Sign in with Malafat.
- Monthly summary email. Daily backups. Portal in Arabic, English, Hebrew; landing in Arabic and English.

## Built, in review or about to ship (safe to call "soon")
- Phone 0.3.0 (in store review): Starter and plan names, two-step sign-in, client ledger card (balance, months, running balance), receipt category suggested from the vendor, roles on firms (submitter sees only expenses and receipts), shorter wording everywhere.
- Vendor bills: record what you owe suppliers, see what's due, record a payment (portal built; phone built).
- Read a bank or card statement into transactions (API built).
- Client statements: a PDF for the client or the accountant, CSV, and a live link the client can open.
- Firm roles in the portal (owner, bookkeeper, submitter).

## Do not promote (accountant channel: sold directly to accountants, not on the landing or stores)
- The accountant's desk, Client books, adding customers, claim codes, accountant plan, VAT period reminders. Public audience: businesses and growing freelancers.

## Do not promise
- Tax Authority allocation numbers (Basel removed that promise from the store deck).
- Any price on the phone surfaces. Plans are managed on the web.
- Any country by name in marketing copy.

## Rules the copy must follow
- Audience: businesses and growing freelancers. "Freelancers" is allowed now (the Nov 22 deck's ban is lifted); keep "starting out" out.
- Arabic first, right to left; every surface opens in Arabic until a person chooses. English name is always "MTB3A" (Arabic: متابعة).
- Minimal copy: only what the person needs to act. No "how it works" lines, no reassurance, no filler. If removing a sentence loses nothing, remove it.
- - No money totals as hero numbers. Sample data is invented (Furniture Co., Digital Agency...).
- Levantine month names (كانون الثاني, not يناير). Western digits, 24-hour time.
- Telemetry stays as is: don't add trackers.
