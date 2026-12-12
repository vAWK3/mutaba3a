# Support mailbox, the one-working-day rule and the contact log (MUT-1239, S0 of epic MUT-1238)

Internal. This is how support runs by hand: until `support_desk` is on, and after it for everything that doesn't come
through the desk (mail to info@, WhatsApp, calls from testers). The desk (S1-S7) automates the same rule for threads
opened in the portal, the phone app and `support@mtb3a.cloud`; its clock uses the same working hours as this page.

## 1. The shared mailbox

- **Mailbox:** `info@mtb3a.com` (Microsoft 365, MUT-382). It is named in the terms, the privacy policy, the portal
  (`SUPPORT_EMAIL`) and the phone (`legal_links.dart`). `info@malafat.app` keeps forwarding to it.
- **Who reads it:** Basel and the assistant. Each of them signs in as themselves. The password is never shared.
  How to set it up is in §6, step 1.
- **Categories** (Outlook › Categorize). Every thread carries one priority and one owner:

  | Category | Means | Examples |
  |---|---|---|
  | `P1` | Can't work or money is wrong: a reply within **4 working hours** | Can't sign in, an amount or a document is wrong, Tax Authority number, a security worry |
  | `P2` | A question or a billing matter: a reply within **1 working day** | How do I…, invoice or card, anything else |
  | `P3` | An idea: a reply within **1 working day** (a thank-you and where it goes) | Feature requests |
  | `Owner: Basel` / `Owner: Assistant` | Who answers. Whoever opens it first takes it | |
  | `Done` | Answered and nothing left to do | |

  The P1/P2/P3 split is the desk's (plan D6: signin, money, tax_authority, security = P1; how_to, billing, other =
  P2; idea = P3), so the contact log and the desk's numbers compare.
- **Identity:** act only on mail from the account's own address (pilot runbook §6). A password reset or a deletion
  asked from another address waits for a reply from the account's address.

## 2. The one-working-day rule

- **Promise:** a first reply within **one working day** (P1: within 4 working hours). A first reply can be "we're on
  it, here's when", but it's sent within the promise.
- **Working time:** Monday to Friday, 09:00-17:00 **Asia/Jerusalem**, holidays skipped. These are the desk's settings
  (Basel, 2026-12-07, MUT-1240). A mail that arrives at 16:30 on Friday is due by 16:30 on Monday.
- **Sweeps:** Basel on **Monday, Wednesday and Friday at 09:00, 13:00 and 16:00**. The assistant on **Tuesday and
  Thursday** at the same times, so no working day goes without a sweep. *(The ticket names only Basel's days. The
  assistant's days are a proposal that keeps the one-day promise; pending Basel.)*
  A sweep covers: unread mail in `info@`, Netlify Forms › `hosted-request` (pilot runbook §6), WhatsApp from testers,
  and missed calls. Each contact becomes a row in the log (§4) before it is answered.
- **Once the desk is on:** a new thread reaches every operator's phone at once (push, category only; P1 also by mail), the Messages tab counts every thread waiting for a reply, and a morning digest mail (first hour of a working day, only when something waits) is the safety net. The desk's own sweep (every 10 minutes) nudges the owner before a thread is late. The manual
  sweeps then cover only what reaches `info@`, WhatsApp and calls. A mail to `info@` that is a product question gets a
  reply and a row; it is not copied into the desk.

## 3. Saved replies

Four replies, each in Arabic, English and Hebrew. In Outlook they are **My Templates** (Outlook on the web: New mail ›
⋯ › My Templates) on both people's accounts. Once the desk is on, add the same four to the desk's saved replies
(operator console › Support › Settings › Saved replies). The texts are in `support-saved-replies.md`, with
placeholders in `[brackets]` that you fill in before sending.

| Saved reply | When |
|---|---|
| Cancellation | "How do I cancel?" / "Cancel my plan" |
| Failed card | "I got a mail that my card failed" (pilot runbook §1.10) |
| Pilot price | "What will I pay?" from a pilot tester |
| Password reset | "I can't sign in" / "I forgot my password" |

## 4. The contact log

- **Where:** one sheet, `MTB3A support contact log`, in Basel's drive, shared with the assistant (edit). Start it from
  `support-contact-log-template.csv` (File › Import).
- **One row per contact,** whatever the channel: mail, WhatsApp, a call, a word in person from a tester.
- **Columns:**

  | Column | What goes in |
  |---|---|
  | `date` | The day and time it arrived, `YYYY-MM-DD HH:MM` (24-hour, Asia/Jerusalem) |
  | `channel` | `mail`, `whatsapp`, `call`, `in_person`, `desk` |
  | `who` | A first name or the business. Never an ID number, an amount or document text |
  | `asked` | One line: what they wanted, in their words where it's short |
  | `category` | `signin`, `money`, `tax_authority`, `security`, `how_to`, `billing`, `idea`, `other` (the desk's categories) |
  | `priority` | `P1`, `P2`, `P3` |
  | `owner` | `Basel` or `Assistant` |
  | `first_reply_at` | When the first reply went out |
  | `minutes_to_first_reply` | Working minutes from `date` to `first_reply_at` (count only 09:00-17:00 Mon-Fri) |
  | `outcome` | `product_fix` (a bug or change filed: put the MUT key in `notes`), `guide` (a guide written or updated), `answer` (an answer only) |
  | `notes` | A MUT key, a guide id, anything the next person needs |

  `outcome` uses the desk's three closing outcomes (plan D8), so the log and the desk's numbers (S7) add up.
- **Start date:** the day the mailbox is shared (§6 step 1). Back-fill every contact since then from `info@`'s sent
  folder and WhatsApp.
- **After ten rows:** Basel shares the sheet in the MUT-1238 epic (a comment with the link). Those ten rows decide
  the order of the S4 guides and whether the call allowance (MUT-1245) needs other numbers.

## 5. Calls (MUT-1245)

Calls are never promised (no plan or pricing page names them). A call is offered by the person on support, from a
desk thread, within the plan's call allowance (support settings). A call that comes in from a tester by phone is a
row in the log with `channel = call`.

## 6. What only Basel can do

1. **Share the mailbox** (Microsoft 365 admin centre › Users › `info@mtb3a.com` › Mailbox permissions › Read and
   manage + Send as › add the assistant's account). If `info@` is a licensed user rather than a shared mailbox, first
   convert it (Users › the user › Mail › Convert to shared mailbox). A shared mailbox needs no licence under 50 GB.
2. **Create the categories** in §1 once. They are shared with everyone who opens the mailbox.
3. **Add the four saved replies** (§3) as My Templates on his own account; the assistant does the same on theirs.
4. **Create the contact log sheet** (§4) from the template and share it with the assistant (edit).
5. **Approve the Arabic and Hebrew** of the saved replies (`support-saved-replies.md`, drafts until he or a native
   reviewer approves them, per `docs/i18n/arabic-copy.md`).
6. **Agree the assistant's sweep days** (§2, pending).
7. **Decide when the public promise changes to one working day.** The pilot offer (internal) says one working day
   from the day the shared mailbox is live. These public texts still say 2 working days and change only on his
   word, because they're terms the person accepted (a new terms version means a re-accept, MUT-732): the terms
   (`src/content/legal/terms/2026-12-07.en.json`, the support clause) and the privacy policy
   (`landing.privacyPolicy.contact.body`). Two more say 2 working days but aren't support replies and can stay: the
   /hosted request form (`landing.requestAccount.form.lead`, `.success.body`: an offer by mail) and "We're reviewing
   your account" (`hosted.underReview.body` and its mail in `server/src/email/templates/copy.ts`: account approval).
8. **After ten rows,** share the sheet in MUT-1238 (§4).
