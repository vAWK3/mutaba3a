# MUT-2250 Research: accountant review desk

epic-ops planner, 2026-12-18. Light pass (resource order active: no builds, no live-site verification this round). Patterns below come from the planner's knowledge of these products, **not verified on a live page today**; verify before quoting any of them outside this doc.

## 1. The person's life

**The reviewer.** The pilot accountant: runs an office of two partners, an auditor, a data-entry clerk and an admin (memory MUT-1428). Reads Hebrew first, works on a desktop all day in tax software and on WhatsApp on the phone between meetings. Already has an MTB3A account with the accountant role and uses the Client books desk for the pilot. Time is the scarce thing: a question that takes him more than a minute to find and answer waits until the next meeting.

**The askers.** Basel and the epic-ops agents. Today they collect questions in a Jira story (MUT-2247, nine questions), Basel walks through them in a meeting (21 or 22 Dec 2026), then copies answers to tickets by hand. Help pages that cite tax law already need a recorded review (MUT-698): `src/content/help/reviews.json` is append-only, edited by hand, reviewer `"accountant"`, approval recorded as "Basel, date". Nothing ties a review row to what the accountant actually said.

**What it costs today.** Answers live in Basel's head or meeting notes; the reviewer of record is a placeholder string; every ticket waiting on the accountant waits for a meeting; a blog post or calculator can't honestly say "Reviewed by X on date".

## 2. Similar tools and how they handle the moment

| Tool | Flow | Steal | Avoid |
|---|---|---|---|
| **Health/finance publishers' "Reviewed by" (Healthline "Medically reviewed by", Investopedia "Fact checked by", NerdWallet)** | A named expert, a date, a link to the reviewer's bio; the byline sits under the title. Re-reviewed on a schedule; date updates only after a new review. | Byline = name + date, from a record; date never edited by hand. | Bio pages with credentials we can't verify; a byline on pages he never saw. |
| **Filestage / Ziflow (content proofing)** | Reviewer gets an email link to one item, sees the content, taps Approve or Request changes with a comment; every new upload is a new version; approval is per version. | Approve / Request changes as the two big actions; versions locked after approval; email straight to the item. | Heavy annotation tools, many review steps, per-seat pricing. |
| **Jira Service Management portal** | Customer portal with request types, email notifications, reply by email. | Email-reply-to-answer. | A licence per agent, double entry back into our DB, an English-first UI with weak Hebrew RTL. |
| **Linear Asks / Slack approvals** | A question posted in chat becomes a ticket; answer in the thread. | Lowest friction for the asker. | Identity tied to another vendor; no public record we control. |
| **GitHub PR review** | Approve / Request changes / Comment, bound to a specific commit; a new push dismisses the approval. | Approval binds to a content hash; a change after approval needs a new approval. | Developer UI. |
| **Israeli accountant portals (e.g. the client-portal side of Hashavshevet/Rivhit-type office tools)** | Office sees a list of client requests with status; replies in Hebrew; attachments. | Status list the accountant already knows; Hebrew-first. | They are for clients' requests, not for a vendor asking him. |
| **MTB3A's own Epic Inbox / Review Desk** | Artifact page with a shared database; Basel taps A/B or Approve / Needs changes from his phone; agents read answers. | Option buttons for multiple-choice questions; one-line question readable on a phone; agents read the answer. | Outside the product DB, link-shared, Basel's account only. |

## 3. Content

- Status words reviewers know: Open / Answered / Approved / Changes asked / Closed (he: פתוח / נענה / אושר / נדרשים שינויים / סגור; ar: مفتوح / تمّت الإجابة / مُعتمَد / مطلوب تعديل / مغلق, through arabic-copy-pass before use).
- Public byline: en "Reviewed by {name}, {date}", he "נבדק על ידי {name}, {date}", ar «راجعه {name}، {date}». The name is the reviewer's display name as he approved it to be shown (no title claims we can't check).
- Email: subject names the count only ("2 questions from MTB3A"), body lists titles, one button. Same mail system and unsubscribe as other service mail.

## 4. Steal / avoid

Steal:
1. Approval bound to the exact version (GitHub PR, Filestage): approving v2 doesn't approve v3.
2. Two big actions on content: Approve, Ask for changes; one text answer on questions (Filestage, our Review Desk).
3. Multiple-choice answers where the asker can offer options (Epic Inbox), with "other" as free text.
4. Byline only from a record, date only from the record (Healthline; our own MUT-698 rule).
5. Email straight to the open list, sign-in he already has (JSM email links, without its portal).

Avoid:
1. A second identity system for one reviewer (option B, JSM).
2. Approvals living outside our database (Epic-Inbox page, Confluence).
3. Long-lived bearer links as the only identity for something we show publicly as his approval (option C alone).
4. Explainer text in the reviewer's screen.
5. Any client data in the item (the reviewer sees only the question and its context link).
