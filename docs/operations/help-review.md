# Help pages that cite tax law: recorded review (MUT-698)

A published help page with `citesRule: true` needs a recorded review by the accountant. The record is
`src/content/help/reviews.json` (append-only). A page's "last reviewed" date on the site comes only from it.

## Rules (one source: `src/content/help/reviewRules.ts`)
- Reviewer id: `accountant`. A review names the page, the languages reviewed, the date, the ticket and a note.
- A page is as reviewed as its least-reviewed language (the oldest of each language's latest review).
- Due 6 months after the last review. Within 30 days before the due date: "due soon" (reminder). Past it: "overdue".
  More than 30 days past due, or never reviewed: the web build fails (`npm run build:web`, in `scripts/prerender-web.mjs`).
- Only published pages that cite a rule count. Drafts, and pages with `citesRule: false`, never fail the build.
  Web guides (`src/content/guides`) become help pages with `citesRule: false`; set it in `guidePages.ts` if a guide states a rule.

## Record a review
Append to `reviews.json`, then run `npm run help-review`:

    { "page": "what-is-an-allocation-number", "languages": ["ar","en","he"], "date": "2026-12-15",
      "reviewer": "accountant", "ticket": "MUT-700", "note": "" }

## One urgent release past the deadline
`HELP_REVIEW_OVERRIDE=MUT-123 npm run build:web` (a ticket key, environment only, nothing is stored). The build
prints a warning that overdue tax pages ship unreviewed. A shape error in `reviews.json` is never excused.

## Monthly reminder
`node scripts/help-review/remind-help-review.mjs` adds one item to Basel's inbox (`~/Work/tools/epic-ops/bin/away inbox add`)
when a tax page is due within 30 days, overdue or never reviewed, and prints "nothing due" otherwise (`--dry-run` shows the command).
Run it on the 1st of each month at 09:00, from the repo's main checkout:

    0 9 1 * * cd ~/Work/Barmajiyat/Mutaba3a/mini-crm && node scripts/help-review/remind-help-review.mjs

(or as a monthly epic-ops autopilot task with the same command). This repo does not create the scheduler; whoever owns
the Mac's cron or the autopilot adds the line.

## Checks
`npm run help-review` (the same check the build runs) and `npm run help-review:test`.
