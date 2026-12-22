# MUT-2048 research: weekly feature guide by mail, measured

Planner (epic-ops), 2026-12-22. Patterns only; no competitor text or art is copied.
Verification: items marked (known) come from product knowledge and public help pages read before this session; they were not re-opened on a live page today. Nothing here is a number we measured unless it says "measured".

## The person's life

- **Who.** An owner (freelancer, small firm, a goods business like the livestock pilot) who signed up, recorded a few entries, and uses one or two features out of habit. Mostly phone during the day, portal at the desk for documents and reports.
- **When the mail lands.** Sunday 10:00 Israel time: the start of the Israeli work week, before the day's rush; for Arab-world owners also a working morning. Read on the phone, usually in Gmail or Apple Mail, often between two other tasks.
- **What they do today instead.** Nothing. They don't open Help, they don't look for features; they ask a friend, their accountant, or WhatsApp us. A feature they don't know is time they keep losing (typing a bank text by hand, chasing a receipt, re-typing an invoice elsewhere).
- **Cost of getting it wrong.** A weekly mail that feels like noise gets one click on "Unsubscribe" or, worse, a spam report that hurts the domain's sending reputation (MUT-892 DMARC, Resend suppressions).

## Usage today (measured, PostHog project 304889, last 45 days, production)

- `guide_opened`: 43 opens by 7 people; `guide_finished`: 17 by 4 people. Guides are read, by very few.
- **No mail event reaches PostHog**: `earlier_mail_sent`, `welcome_mail_sent`, `welcome_mail_step_opened`, `mail_prefs_changed`, `marketing_email_consent_changed` are absent from the project's taxonomy. The MUT-1852 mail (23 accounts, 2026-12-13) is not measurable in PostHog at all, which is why MUT-2049 reads the database.
- The send log `email_deliveries` is pruned at 30 days on every API start (`MAIL_LOG_RETENTION_MS`, `server/src/index.ts`): the MUT-1852 rows go on or after 2027-01-12.
- Real accounts are few (Basel is the only payer; ~25 earlier accounts). Any effect we read will be counts, never rates.

## Similar products (how the exact flow works)

1. **Notion / Slack onboarding drips (known).** A short sequence after sign-up, each mail one feature, one button that deep-links into the feature. Mails stop or skip when the product sees the feature used. Praise: relevant. Complaint: too many mails in week one.
2. **Wave (accounting, known).** Monthly product mails plus behaviour-triggered tips ("send your first invoice"). Unsubscribe page lists categories with checkboxes; a one-click in the header turns off only that category.
3. **QuickBooks / Intuit (known).** Marketing preferences centre with many categories; reviewers complain it is hard to stop everything. Lesson: few categories, one obvious "stop all".
4. **Duolingo (known).** Weekly progress mail, very short, one action; frequency respected; unsubscribe per mail type. Best-in-class at "one thing per mail".
5. **iCount / Green Invoice (Israel, known).** Feature announcements by mail and in-app; subjects in Hebrew, short, without a heavy label (Basel's MUT-2050 call matches what the local market does).
6. **Linear (known).** Changelog mail, opt-in, one switch; links tagged with UTM, no open pixel by default.
7. **Superhuman / HEY (known).** Strong stance against open pixels; HEY blocks them. Our "no open pixel" rule is right: Apple Mail Privacy Protection makes opens meaningless anyway.

## Content

- **Subject:** a verb and the benefit, under ~45 characters so it fits a phone preview: "Scan a receipt in 3 seconds" style. No label, no emoji, no exclamation.
- **Body:** the guide's title, one line (its `lead`), one picture (the guide's existing `hero`), one button into the feature. The guide files (`src/content/guides/*.json`) already carry approved ar/en/he `title` and `lead`: reuse them, write only subjects and button labels.
- **Arabic:** MSA with common words (memory: common words only; «برنامج» not «باقة»; زبون vs عميل). Levantine month names if a date appears (none planned).
- **Footer:** recipient line, Privacy, and "Stop the weekly guide" (one-click). Hebrew draft until MUT-689.

## Steal / avoid

- Steal: **one feature per mail, one button, deep link** (Duolingo, Notion).
- Steal: **skip when the feature is already used** (Slack, Notion): our `ladderOf()` already knows `used` features.
- Steal: **per-type one-click plus a clear "stop all"** on the landing page (Wave), not a 12-row preference centre (QuickBooks trap).
- Steal: **tagged links, no pixel** (Linear, HEY).
- Avoid: week-one pile-up (Notion complaints): skip accounts younger than 7 days; never in a week product news went out.
- Avoid: link-scanner false clicks (Outlook Safe Links, Gmail scanners prefetch links): count GET only, ignore HEAD, and mark clicks under 60 s after the send as `prefetch`.
