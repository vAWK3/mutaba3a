# MUT-1402 rest: VAT at risk (MUT-1795/1796/1797) and suggestions on To review (MUT-1804 entry point 1). Research

ux-architect, 2026-12-17. Patterns only, no copied text. **Verified** = read on the vendor's live help page today. **Search only** = seen in search results or third-party pages, not opened on the vendor's own page.

## Two moments

- **(a) Missing receipt → what it costs.** How apps ask for missing documents and whether they put a figure on it.
- **(b) A suggestion on an incoming item.** How apps show "this looks like statement row X" or "this disagrees" on the item being reviewed.

## Apps

| App | (a) Missing documents | (b) Suggestion on an item | Source |
|---|---|---|---|
| **Morning (Green Invoice)** | The bank and card connection lists transactions and lets the owner save an expense from one. I found no "no document" count or VAT figure. | The help page names no match suggestion. Transactions show beside the books. | **Verified**: greeninvoice.co.il/help-center/connecting-banking (Best plan and up, one-way feed) |
| **iCount** | The app listing names an area that gathers the income and expenses still waiting on the owner. No VAT figure seen. | The marketing page claims reconciliation. No help page found on how a suggestion looks. | **Search only**: App Store listing, icount.net features |
| **Rivhit** | Nothing found on missing documents. | Nothing found. Israeli articles describe the market pattern: exact matches close themselves and the doubtful ones go to the bookkeeper to approve in one click. | **Search only**: financa.co.il, jdn.co.il (generic, not Rivhit) |
| **Xero** | The ideas forum asks for a "transactions without a receipt" report, so it doesn't exist as a feature. | Each bank line shows its suggested match **beside the line**. With no suggestion, the line says so and offers Find & Match, Create or Discuss. | **Search only**: Xero ideas forum and partner help pages |
| **QuickBooks Online** | Receipts land in For review. A receipt uploaded before its bank line arrives isn't suggested until the person re-matches. | The suggestion sits in its own column on the row. Expanding the row shows the detail, Post confirms it, and "Find other match" is the escape. Newer AI pages hide low-confidence suggestions instead of showing a weak one. | **Verified**: QBO "Match online bank transactions" (US). The confidence badge and hidden low-confidence suggestions are **search only** (AI suggestions article) |
| **Dext (Hubdoc)** | **Request paperwork**: pick bank transactions with no document and send the request to a person, who gets it in the mobile app. They upload (marked answered, then matched) or dismiss it, which leaves the line marked "Unavailable paperwork". A Missing Paperwork report lists what's still outstanding. Dext says Hubdoc's fetch was withdrawn. | A Match column on the transactions table shows whether a document was found. | **Verified**: help.dext.com "Requesting paperwork for bank transactions". The Hubdoc claim is **search only** (Dext's own comparison page) |
| **Expensify** | A missing receipt over the workspace's receipt-required amount becomes a **violation on the expense**: an exclamation icon whose hover gives the short reason, with detail below the list. Red must be fixed before submitting; yellow is advisory. | The violation sits on the expense row itself, and nothing shows when there's nothing to fix. | **Verified**: help.expensify.com "Enable and set up expense violations" |

## What nobody does

None of the seven puts a **tax figure** on missing documents. Each one shows a count, a list or a report. "₪X VAT you might miss" is new ground, so it has to stay modest: one figure, hedged, and on a working view only, never on a dashboard.

## Steal

1. **Suggestion beside what it's about** (Xero, QBO): the suggestion sits next to the line it concerns, with the action right there. → Q2 A.
2. **Silence when fine** (Expensify, and QBO hiding weak suggestions): no "all clear" and no empty panel. → Q2 in every alternative (AC9).
3. **Icon on the row, words on hover or tap** (Expensify violations). This is also Basel's rule for status notes. → Q2 gallery tile, Q1 never on a row.
4. **Dismiss leaves a trace** (Dext "Unavailable paperwork"): a dismissed request leaves a mark. MTB3A has this already: No receipt takes the expense off Needs receipt, with Undo. → Q1 counts only what's still unwaived.
5. **Ask someone who has the paper** (Dext Request paperwork). → Q1 "Share list" (the phone's Share): the period's missing receipts sent as a list through the system share sheet, for a partner or the person holding the paper. No new intake.
6. **One-click approval of the doubtful ones** (Israeli market pattern) → each suggestion has one fix button that runs the Books check action, never a form.

## Avoid

1. **A dashboard tile with a total** (none of them puts one on a home page, and Basel forbids it): the figure lives on Needs receipt and in Books check only.
2. **A violations colour scale** (Expensify red and yellow): our suggestions are all SUGGESTED, so they get one tone (butter), never rose.
3. **Hidden behind a column you must expand** (QBO's sparkle row): one extra step for every item. Q2 B tests whether a chip is worth that step.
4. **Recipient must have an account** (Dext requests go only to signed-in app users): Share list goes through the system sheet to anyone.
5. **Weak suggestions shown with the same weight as strong ones**: the engine already shows only SUGGESTED findings. Don't add a confidence score to the UI.
