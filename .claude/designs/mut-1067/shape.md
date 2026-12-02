## Shape (epic-ops planner, 2026-12-02)

Research: `research.md` (plan branch `plan/mut-1067`, mini-crm `.claude/designs/mut-1067/`). Basel's text above stands; this section adds to it.

**Problem.** Most of what a business pays for online already lives in its email: shop orders, SaaS and utility invoices, supplier PDFs. Getting one into MTB3A takes 4 to 6 taps across two apps today. Order emails with no attachment can't be shared at all, so most of these never reach the books. In the region, only Morning, SUMIT and Wafeq take email, and none of them reads order emails without a file. Morning keeps it to its top plan.

**Who.** Owners of established businesses, and people keeping personal books, on any paid plan. Phone first for one-off forwards; desktop for month-end catch-up. Accountants with access to a client's profile can add senders for it.

**Jobs.**
- When an order or invoice email arrives, I want to forward it in one tap from my mail app, so it's in my books without opening MTB3A.
- When a supplier emails me every month, I want my mail app to forward it automatically, so I never touch it again.
- When I sit down to review, I want everything that came by email waiting in To review with what was read already filled, so I only check and approve.
- When something I forwarded doesn't show up, I want to see that it arrived and what happened to it, so I don't have to guess.

**Success.** Each measure, then where it comes from:
- Setup rate: people who send a first email within 7 days of seeing the onboarding. PostHog `receipt_email_onboarding_seen` → server `receipt_email_received{outcome:filed}`.
- Share of new receipts that arrive by email, among people who set it up. Receipt `source`.
- Median time from email received to approved.
- Edit rate on email reads by source (rules, OCR, AI, fingerprint).
- Outcome mix: filed, duplicate, over_cap, unknown_sender, spoofed, not_a_purchase.
- Usability test: at least 4 of 5 people forward a real order and approve it without help.
- Baseline: none. PostHog has no receipt events and prod reads about 35 uploads a month, so these events are the first baseline.

**v1 scope.**
- Inbound route and provider (spike). DNS change written, not applied.
- Senders: the account email is on by default. Extra addresses are confirmed by a link. Each sender points to one profile.
- Intake pipeline:
  - DMARC gate.
  - Sender match, including Gmail and Outlook automatic forwards attributed by envelope and ARC.
  - Forward unwrapping.
  - One receipt per attachment.
  - Dedupe by Message-ID plus content hash, and by shop plus order number.
  - Cap.
  - History of what arrived.
  - A shared intake entry point (WhatsApp reuses it).
- Gmail forwarding confirmation, shown to the person who asked.
- Body-only order emails:
  - A classifier (purchase / shipping / refund / cancel).
  - Per-shop rules for AliExpress, Amazon, SHEIN, ASOS, eBay and Next.
  - Opted-in AI for the rest.
  - The body rendered to a full-length PDF as the original.
- Receipt `source = email` with a "From email" label. Open the original email on portal and phone.
- Portal and phone settings, onboarding card, empty state, the cap line.
- Fingerprints that prefill the next email from the same shop (fill-absent only).
- Privacy text, help pages, flag stages, PostHog dashboard, usability test.

**Later.**
- More shops: Temu, iHerb, Terminal X, KSP, Noon, Namshi.
- `#note`-style subject tags.
- Matching an emailed receipt to an existing expense (Books check MUT-1053).
- Per-shop rules learnt from fingerprints.
- iPad layout polish.

**Out.**
- Auto-saving.
- Per-profile addresses.
- Mailbox OAuth.
- Starter plan (beyond one settings row with See plans).
- WhatsApp (MUT-1081).
- Bank statements.
- Any claim that a forwarded email is a valid tax document.

**Risks.**
1. **Attributing auto-forwards on a shared address.** The From of an auto-forward is the shop, not the person.
   - Mitigation: an SPF pass on the envelope domain, plus an `X-Forwarded-For` or envelope local part that matches a verified sender, plus a valid ARC seal.
   - The spike proves it on Gmail and Outlook. If it can't be proven, auto-forward is out of v1 and only manual forwards file.
   - Manual forwards always need DMARC pass on From.
2. **The provider may not expose DMARC results.** The spike picks a provider that gives raw MIME and an auth verdict. The candidates are Cloudflare Email Routing (the zone is already there) and Resend Receiving.
3. **Shop templates change.** Fixtures per shop; a failed rule lands as empty fields, never a guess.
4. **Tax validity.** Copy never claims it. The help page says the original is kept and the accountant decides.
5. **Spam and abuse of a public address.**
   - Unknown senders are dropped silently and counted.
   - There are rate limits per sender.
   - Unknown or spoofed mail is never stored, so there is no backscatter.
6. **Dependencies.** MUT-950 (plan limits as data) must be live before the cap; MUT-1006 (AI reader) is optional, rules work without it.

**Product questions.** These are Basel's, *pending Basel*, and nothing is blocked on them:
- Q1: layout. **Answered (Basel, 2026-12-02): B "Where receipts land".**
- Q2: monthly email-receipt caps. **Answered (Basel): Solo 50 · Business 200 · Firm 1000, Starter none; plan-limit data.** Over cap: **held and filed on the 1st or after an upgrade**; Starter: one settings row with See plans.
- Q3: **Answered (Basel): a separate meter, not the scan meter; AI reads of emailed receipts still count on the shared AI-read cap.**
- Q-B2: accountants add their own addresses for a client profile. *Pending Basel* (inbox mut-1075-1202221502), built as recommended (allow, own addresses, that client only).

**Build order.**
1. 1068 spike.
2. 1072 senders.
3. 1073 intake.
4. New ticket: auto-forward and Gmail confirmation.
5. 1074 body reader.
6. 1078 fingerprints.
7. Copy deck, wireframes and design brief (1069, 1070, 1071), running in parallel with the server work.
8. 1075 portal and 1076 phone.
9. 1077 onboarding.
10. 1079 privacy and help.
11. 1080 launch.
