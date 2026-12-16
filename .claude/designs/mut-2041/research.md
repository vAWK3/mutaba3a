# MUT-2041 Business Home: research

Tags: [verified live] = fetched or read in a live page this session. [memory/reviews] = from memory or search snippets, not confirmed on a live page. Web access was limited to search plus two page fetches, so most app behaviour is [memory/reviews]. Treat as directional, not proof.

## 1. The person's life

Who (all [memory/reviews], to confirm with the pilot):
- Freelancer, osek patur or murshe: invoices a few clients a month, no bookkeeper day to day. Keeps one thing in mind: "who still owes me".
- Small business owner (shop, clinic, trades): many small receipts, bills, cheques, a VAT period every one or two months.
- Small firm owner or partner: also answers the accountant's questions and chases staff for receipts.
- The accountant is the other side: the person's backlog is the accountant's blocker.

When and where:
- Morning, a 30-second look before the day starts. Between jobs, standing, one hand. After a client pays or a supplier hands over paper.
- Most of the work arrives on WhatsApp: the accountant's "send me the receipt for X", a client's "send me the invoice". The phone is the main device; the desk comes at month end.

What interrupts: customers, calls, driving, site work. Any flow longer than a minute is abandoned. Anything that needs typing in Arabic or Hebrew on the move gets postponed.

What they do today:
- WhatsApp thread with the accountant, photos of receipts in the gallery, paper in a drawer, an Excel sheet, memory.
- Cost: the accountant chases monthly (their time, often billed); missing receipts found at VAT time mean lost deductions; unissued documents mean late invoices and late payment; overdue clients are chased only when remembered. A bad day: VAT deadline arrives and half the receipts are unfound.

Design consequence: Home must answer "what do I need to do today" in one glance, each item finishable in one or two taps from the card.

## 2. Similar apps

### QuickBooks Online (mobile + web) [verified live, help article]
Source: https://quickbooks.intuit.com/learn-support/en-global/help-article/manage-workflows/use-needs-attention-experience-quickbooks-online/L2DTB3sTA_ROW_en
- "Needs Attention" cards: overdue invoices, unreviewed transactions, questions or tasks assigned to you. Each card has one call to action (e.g. "Review the estimate").
- A second list, "Done For You": work AI finished (categorised transactions, a recurring invoice sent), with timestamp and who did it.
- Order: ranked by priority. Home widget shows the top four with a live count and "View all". A tasks icon opens a pane from anywhere. Tasks appear on the mobile home; mobile shows a bit less "done for you".
- Empty state: not described in the article.
- Reviewers [memory/reviews, community posts]: the overdue item sometimes stays on Home after the invoice is paid (https://quickbooks.intuit.com/community/reports-and-accounting-5/when-i-enter-a-payment-for-an-invoice-it-shows-overdue-on-the-home-screen-but-if-i-select-the-invoice-it-shows-as-paid-this-started-just-last-month-frustrating-65207); overdue invoices missing from the category (...59553). Stale cards destroy trust. QuickBooks home also carries money widgets (outstanding invoices, profit) [memory].

### Shopify mobile (Home) [verified live, help page]
Source: https://help.shopify.com/en/manual/shopify-admin/shopify-home
- Order tasks grouped by type with a count each (capture payments, fulfil orders); these cannot be dismissed. Other cards (guides, insights, suggestions) rotate with activity and can be dismissed: swipe on mobile.
- Insights: max three a day, expire after 24 hours; none for low-volume stores. Setup tasks fill new stores. Guide cards show progress and next task.
- Totals: yes, a metrics block (sessions, sales, orders, conversion; four chosen, per user). Not our rule.
- Notifications: not covered on the page.
- Complaint [memory/reviews]: a community thread "Anyone else frustrated with the new Shopify app?" (https://community.shopify.com/t/anyone-else-frustrated-with-the-new-shopify-app/654393), not read in detail.

### Xero Accounting app [search snippets, marketing pages]
https://xero.com/au/accounting-software/xero-accounting-mobile-app
- Dashboard: overdue invoices, bills, bank balances, cash flow, reorderable panels; a "reconcile" button with a count of transactions ready; push alerts for new bank lines; accept a suggested match with one tap. Shows totals and balances. Home layout itself not confirmed [memory/reviews].

### Morning / Green Invoice (Israel) [search snippets; App Store text]
https://apps.apple.com/us/app/-/id6444256065 and https://www.greeninvoice.co.il/
- Store text: payment reminders sent to clients automatically or at a tap, an automatic invoice on each card payment, a pay button on payment-request documents, document, report and expense management from the phone. A "no allocation number above 5,000 NIS from June 2026" notice is on their site (matches MUT-566).
- Home screen layout and any to-do list not confirmed. My recollection [memory/reviews]: home is a document-type grid plus income and expense figures. Strength: fastest document issue in the market. Complaint heard often: feels like a form tool, nothing tells you what is waiting.

### iCount (Israel) [search snippets only]
https://apps.apple.com/us/app/id583446351
- Third-party listing says the dashboard shows open documents and expenses in progress. Reminders and debtors list not confirmed. Hebrew UI only for web (Wix listing). Accounting-first, document-first; reviewers call it dated [memory/reviews].

### Wave / FreshBooks [search snippets]
- Wave metrics show amounts overdue and upcoming payments; automatic reminders are paid (https://www.waveapps.com/blog/send-reminders). A reviewer calls the app laggy.
- FreshBooks: send reminders for unpaid and overdue invoices from the mobile app; notice when an invoice goes overdue or is viewed (https://www.freshbooks.com/en-nz/mobile-apps). Home layout not confirmed.

### Not researched
Rivhit, EZcount, Invoice4U, Qoyod, Daftra, Square, Stripe, Revolut Business, Monzo Business, Linear/GitHub inbox. Pattern knowledge only [memory]: GitHub and Linear inbox = unread dot, mark done, archive; Stripe app = push-first alerts with deep link to the object.

## 3. Content patterns (words, not copy)

All [memory/reviews] except QuickBooks, Shopify labels above.
- Card titles are a noun with a count or a state, not a sentence: "3 to collect", "2 receipts missing", "VAT period due". Hebrew products use short noun phrases with verbs on buttons: "להנפיק", "לשלוח תזכורת", "לצלם". Arabic: verb on the button, count in the title.
- Buttons name the next action: Review, Send reminder, Issue, Scan, Invite. Avoid "View" alone.
- Two groups appear in the best examples: needs you, and done for you or recent. Keep them separate.
- Empty state: one line of praise or "nothing waiting", plus one nudge to the first action ("Add your first client", "Invite your accountant"). Shopify uses setup tasks for new stores, then insights only when there is enough data.
- Notifications: title says what and who, deep-links to the object; dot not count for unread. Overdue wording in Hebrew and Arabic needs the glossary (docs/i18n/glossary.md): To collect / للتحصيل / לגבייה for business, never "debt" in tone.
- All strings go through the glossary and arabic-copy-pass before approval.

## 4. Steal and avoid

Steal
1. One call to action per card, naming the action (QuickBooks Needs Attention).
2. Top four on Home with a live count and "View all" (QuickBooks): bounds the screen and shows the backlog size.
3. Group by type with a count; the things that block money cannot be dismissed, nudges can be swiped away (Shopify).
4. Separate "Done for you / recent" from "Needs you" with who and when (QuickBooks) -- fits recent documents and Books check results.
5. Push with deep link to the object, unread dot not a count (Xero bank-line alerts, GitHub/Linear inbox pattern).

Avoid
1. Stale cards: paid invoice still shown overdue (QuickBooks community reports). Cards must recompute on every payment or sync, and disappear at once.
2. Money totals and metrics block on Home (Shopify, Xero, Wave): breaks our rule and invites anxiety and wrong reading across currencies.
3. Rotating marketing or "discover more" cards beside real tasks (Shopify): dilutes the list; nudges only when there is no data.
4. Reminders hidden behind a plan wall or setup the person never finds (Wave): nudge cards must lead to the action in one tap.
5. A grid of document types as the whole home with no sense of what is waiting (Morning, from memory): the problem this epic fixes.

## Gaps to close before design lock
Open the Morning and iCount apps on a phone and screenshot home, empty state and notification list. Ask the pilot accountant which three items they chase most. Check empty-state behaviour in QuickBooks mobile on a fresh trial.
