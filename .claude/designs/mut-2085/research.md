# MUT-2085 + MUT-2131: research for the portal's business Home

epic-ops planner, 2026-12-17. Builds on `../mut-2041/research.md` (phone business Home, 2026-12-15); only what is new is here.
Tags: **[read]** = the page was read this session. **[snippet]** = search result only. **[memory]** = not checked.

## 1. The person's life

The pilot who asked for this owns a livestock farm: buys from an importer, feeds for about three months, sells to local butchers. Not an accountant. Works mostly on the web portal, at a desk in the evening, with people around (family, workers, a butcher settling up). Nine comments on 2026-12-17; three shape this page:

- Comment 2: "לבדיקה" is on Home, but what should I check?
- Comment 8: Home should let me issue, show the latest documents and clients, and show how the month is going. The figures should not be on screen when somebody stands next to me.
- Comments 6 and 9 (MUT-2132): I issue a document; I don't "add income" and then issue.

Rhythms that share the page and shouldn't look alike:

| What | When it happens | What starts it |
|---|---|---|
| Issue a document | several times a week, in bursts before holidays | a customer orders or pays |
| Add a receipt | most days | paper in the hand |
| Add a statement | once a month **per account** | the bank or card company publishes it |
| Record income without a document | now and then | cash in, nothing issued |
| Look at the month | once or twice a week | a decision to buy or pay |

Missing the monthly one costs most: without the statement, Books check can't match what was paid and the accountant asks for it at VAT time.

Card statements don't all come on the 1st. A bookkeeping guide says bank accounts usually close at month end and cards often mid-month (it names the 18th and 22nd), and advises asking the day after the close, not on the 1st [read, Point]. This supports D2 (per account) and D3 (learned day): one shared "statements" date would be wrong for most cards.

## 2. Usage today (PostHog 304889, `environment = production`, 60 days to 2026-12-17)

Raw SQL counts, before the project's test-account filter. Anecdote, not trend.

| Event | Web | Phone |
|---|---|---|
| `expense_recorded` | 40, 3 people, 6 days | 74, 5 people |
| `receipt_filed` | 19, 1 person, **1 day** | 17, 2 people |
| `statement_confirmed` | 17, 4 people, **4 days** | none in this query |
| `income_recorded` | 4, 2 people | 14, 6 people |
| `review_opened` | 7, 3 people | 15, 4 people |
| `document_issued` | 0 | 2, 1 person |

- Statements arrive in clumps (17 on 4 days), which fits "caught up when someone remembered".
- The portal's Home sends no view or action event today, so nobody can say what people do first there. **The events in this epic are the first baseline.**

## 3. Similar apps

| App | What Home does | For us |
|---|---|---|
| **QuickBooks Online** [read, help page updated 2026-10] | "Create actions" first (up to 10 shortcuts, the person chooses), then "Business at a glance" widgets (Profit & Loss, Expenses, Bank Accounts, Needs Attention…). **Privacy** on Home hides the financial figures. | Actions first, figures after. Its privacy is opt-in: figures are on screen until you think of hiding them. Ours is the reverse. |
| **Xero** [read, 2025-11] | Widgets: profit or loss, bank accounts, bills, cash in and out, invoices owed, recent invoice payments, a tasks list. Drag, hide, up to four columns. One-click add inside the bills widget. | The action sits beside the thing it adds to. Customising is the cost of showing too much: avoid. |
| **Morning** (Israel) [read: only an image description] | The phone home is described as an income summary with quick actions. | The local habit is issue from home. Nothing found about what is waiting. Desktop home not verified. |
| **iCount** (Israel) [snippet] | App notes describe one area for income and expenses that still need attention. | The local market is moving to "what is waiting", too. |
| **Dext** [read, 2026-06] | Compares opening and closing balances and dates between uploaded statements, shows a missing period as an alert with **Add documents** (account already chosen) or **Dismiss**. | Open the upload with the account chosen. It looks backwards only: it never says when the next one is due. |
| **Hubdoc** [snippet] | Fetches statements itself on a schedule. | The best answer is no task at all (bank feeds, MUT-1553, later). Until then, a date. |
| **Revolut** [snippet; the page refused us] | Hides the balance with a blur; a setting. | Blur is a known sign for "hidden". But a blurred number still leaks its length: hide the digits themselves. |
| **Bank of Ireland UK, BBVA Argentina, Capitec, Clave** [Clave read, others snippet] | An eye icon by the balance; Capitec swaps it for asterisks; Clave says it is for public places and screen sharing. | The eye beside the figure is what people know. Saying why is rare: Basel asks for it, and it is our difference. |

No app we checked shows a next-due day per account for statements.

## 4. Content

- Actions are verb + noun (Issue document, Add receipt, Add statement).
- Cadence as data: "Next 10 January", "Added 3 December", "Late, was due 1 December". Never "we expect your statement around…".
- Review groups say the noun and the count: "Expenses to review · 3".
- Privacy line: one short sentence in the second person. Basel's Hebrew draft: "מוסתר כדי שאנשים לידכם לא יראו".
- Words come from `docs/i18n/glossary.md`.

## 5. Steal / avoid

Steal
1. Actions first, figures after (QuickBooks).
2. The upload opens with the account chosen (Dext).
3. The eye beside the figure (banks).
4. The action next to what it adds to (Xero bills).
5. Asked the day after it closes, per account (Point).

Avoid
1. Figures on by default with an opt-in privacy switch (QuickBooks).
2. A customisable widget board (Xero, QuickBooks): a sign the page shows too much.
3. Looking only backwards for gaps (Dext).
4. A bare count with no noun (our own Home today).
5. Blurred real digits: readable by screen readers and leak the size of the number.

## Not verified
Morning's and iCount's desktop home (need a logged-in look; Basel or the pilot can send a screenshot). Whether QuickBooks' Privacy stays on between visits.

## Sources
- https://quickbooks.intuit.com/learn-support/en-us/help-article/product-setup/customize-home-page-quickbooks-online/L0ryPsyjD_US_en_US
- https://blog.xero.com/product-updates/new-xero-homepage/
- https://help.dext.com/en/articles/702328-how-to-detect-missing-bank-data-in-dext
- https://getpoint.ai/guides/email-for-bookkeepers/the-missing-statement (vendor guide)
- https://www.greeninvoice.co.il/mobile-app/
- https://docs.getclave.com/en/hiding-balances
- https://apps.apple.com/us/app/id583446351 (iCount)
- https://www.bankofirelanduk.com/online-banking/365-online-and-mobile/
- https://play.google.com/store/apps/details?id=com.bbva.nxt_argentina
- https://pointscastle.com/blog/how-to-hide-my-balance-on-the-capitec-app
- https://help.revolut.com/en-IN/help/profile-and-plan/settings/question-why-is-my-balance-blurry/ (403)
