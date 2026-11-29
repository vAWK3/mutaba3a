# Claude Design prompt: MTB3A landing refresh (paste this, attach landing-refresh-assets.zip)

Redesign and extend the MTB3A marketing landing page (mtb3a.com), Arabic first and right to left, with an English version that mirrors it. Read the zip first: `FEATURES.md` (what is live and what is soon), `current-copy/` (today's copy, en and ar), `current-landing/` (today's structure, CSS and HTML-mock components), `design-system/` (DESIGN.md, tokens, fonts: Thmanyah Sans, Thmanyah Serif Display for headings, IBM Plex Mono for amounts), `brand/`, `illustrations/` (the existing Claude Design scene set, reuse its style), `phone-captures-0.2.0/` (real phone screens).

## What MTB3A is
MTB3A (متابعة) tracks who owes a business money, what came in and what went out, per currency, on iPhone, Android and a web portal. Audience: businesses and growing freelancers (sole traders, small firms, established or growing). The accountant side of the product is sold directly to accountants, off the landing and the stores: no accountant desk, customers list, claim codes or Client books on the landing, App Store or Google Play. Never name a country.

## What changed since the current page
Today's page sells three ideas: a page per client, record a payment in two taps, many businesses. Add the product's new weight, in this order of importance:
1. Receipts read for you (photo or PDF to vendor, date, amount, currency).
2. Invoices and receipts issued from the phone and the portal (tax invoices, receipts, credit notes, payment requests; PDFs in Arabic, Hebrew or English).
3. Your accountant, from the owner's side only: share your books read-only, or with a PIN link, and end access any time. One small chapter or a line, not a feature section. No accountant desk, customers list, claim codes or Client books.
4. Free Starter plan, then Solo, Business, Firm. One line, no price grid on the landing beyond what exists today.
5. Safer sign-in: two-step and passkeys, said once, small.
6. Coming soon (tag each clearly as "قريبًا" / "Soon", never as live): supplier bills (what you owe, what's due, record a payment), reading a bank or card statement into entries, client statements (PDF, CSV, a live link).

## Page structure (change it if a better one serves the story)
Hero, then one idea per chapter: clients, payment, receipts, invoices, businesses, share-with-accountant (small), "coming soon" strip, privacy band, get it (Starter free), phone, Malafat, FAQ. Keep the existing hero promise "سجّلها قبل أن تنساها / Log it before you forget it" unless you can beat it.

## Hard rules
- Minimal copy. Write only what a person needs to act. No how-it-works sentences, no reassurance, no filler; a heading plus one short line per chapter at most.
- Real device captures only where a capture exists; otherwise draw HTML mocks in the same code style as `current-landing/components/mocks` (invented data: Furniture Co., Digital Agency; no money totals as hero numbers).
- Arabic is formal, natural MSA written for Arabic, never translated word for word. Levantine month names, Western digits, 24-hour time. "MTB3A" stays Latin in English text and Arabic text alike.
- Colours by role from DESIGN.md (lavender accent, mint, butter, rose, peach); every pairing keeps contrast (7:1 body, 4.5:1 minimum). Light and dark, both.
- Full RTL mirroring, including mocks, arrows and motion direction. Respect reduced motion.
- No new trackers, no external fonts or scripts.

## Deliver
1. The full landing as responsive HTML/CSS (desktop 1440, tablet 768, phone 375) in Arabic and English, light and dark.
2. A section list with the final Arabic and English copy, ready to paste into `landing.json` (keep the existing key names where a section stays, new keys for new sections).
3. New illustrations in the existing scene style (SVG, with `-rtl` variants where direction matters) for: receipts read, invoices, sharing with your accountant, coming-soon strip.
4. The mock components needed (receipt scan result, invoice document, supplier bill row, statement import).
5. A shot list of any real phone screen you still need (see `SHOT-LIST.md`).
6. Store screenshot captions (App Store and Google Play), 8 slides, Arabic and English, one headline plus one short line each, following `phone-captures-0.2.0` slide style and the same rules.
