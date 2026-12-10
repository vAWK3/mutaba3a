# MUT-1400 gap tickets: research note (ux-architect, 2026-12-09)

Scope: MUT-1451 (accountant's gallery of a client's documents) and MUT-1582 (business customers: contact name, business name, send after issuing). Sources are product knowledge as of 2026 plus two quick web checks; items marked [V] were checked on the web today, the rest are from known product behaviour and should be treated as likely, not quoted.

## MUT-1451: accountant document galleries

| App | What it does | Steal | Avoid |
|---|---|---|---|
| **Dext Prepare** (Costs / Sales inboxes) | Two separate inboxes, Costs and Sales: the in/out split is the first decision. Grid or list; clicking an item opens a large image beside its extracted fields; arrow keys step to the next item. | The in/out split as the top-level filter; step to the next document without closing the viewer. | Two separate inboxes: the accountant can't see a whole month at once. |
| **Hubdoc** (Xero) | Document list on one side, big preview on the other; filters by supplier and date; "Unpublished" badge. | Master-detail for fast sequential checking (our alternative C). | A dense list with tiny thumbnails reads poorly for photographed receipts. |
| **Xero Files** | Inbox and folders, grid or list toggle kept per user; a file opens in a lightbox with download. | Grid / list toggle that remembers the choice (ours lives in the URL). | Folder management: out of scope, read-only. |
| **morning (Green Invoice), accountant portal** | Accountant sees the client's issued documents and uploaded expenses as lists; opening one shows the PDF. Expenses page shows thumbnails. | Issued documents as typographic rows (number, customer, amount) rather than images: they are uniform PDFs. | Separate pages for income and expenses. |
| **iCount** (accountant access) | Reports and document lists by type and period; PDFs open in a new tab. | Period-first filtering that matches the VAT period. | New tab for every document: loses the place in the list. |
| **Apple Photos / Files** (pattern) | Month headers, contact-sheet density, full-screen viewer with filmstrip, swipe between items. | Month headers in a long gallery (alternative B); filmstrip in the viewer. | Edge-to-edge images without amounts: the accountant needs vendor, amount and date on the card. |

Takeaways for MTB3A:
1. **In / out is the first filter, the period is the second.** Every accountant product splits by direction; ours does it with a segmented control over one gallery (fewer pages).
2. **Receipts are images, issued documents are typography.** A photographed receipt needs a thumbnail; an issued tax invoice is our own PDF and a tile with type, number, customer and amount is faster to read than a shrunken PDF (and costs no rendering).
3. **Step through without closing.** The job is "check the month", so the viewer needs next / previous (‹ ›, arrow keys, swipe on the narrow portal).
4. **Same contents as the period's documents zip** (MUT-1170: `receipts/` + `issued/`): what the accountant sees on screen is what they download.

## MUT-1582: customer contact person and send after issuing

| App | Customer record | After issuing | Steal | Avoid |
|---|---|---|---|---|
| **morning (Green Invoice)** | Client: name, ח.פ./ע.מ., several emails, phone, address, contact. | The issue form has "send to the client by email" with the client's emails prefilled and room for more; documents can also go out by WhatsApp [V: send by email/WhatsApp in one click]. | Prefilled recipients plus "add another"; one action sends to all. | Sending settings scattered over the issue form. |
| **iCount** | Client with company name and a contact name field; multiple emails. | After producing a document, a send-by-email dialog with the client's address. | Contact name as its own field next to the company name. | Long client forms with every field visible. |
| **Xero** | Contact = the organisation; "primary person" plus additional persons, each with "include in emails" [V]. | "Approve & email" in one step; the email dialog lists the included persons. | Contact persons belong to the business; the business name stays the document's name. | Per-person include flags apply to every mail type (users complain [V]): too much for v1. |
| **Stripe Invoicing** | Customer: name, email, optional business name in the invoice; extra CC addresses in customer settings. | "Send invoice" after finalise; the customer's email prefilled, plus CC. | Extra recipients saved per customer, visible at send time. | Silent automatic sends on finalise (our ticket forbids auto-send). |
| **QuickBooks Online** | Company name, title / first / last name, display name; one email field taking several addresses. | "Save and send": the send dialog with To, CC, BCC, editable subject and body. | "Save and send" as one button (alternative B). | Editable subject and body: more decisions, and our subject must never carry amounts. |
| **Zoho Invoice** | Customer type Business / Individual at the top of the form; contact persons list. | "Save and send" plus a send dialog with contact persons as checkboxes. | **Business / Individual switch at the top of the form** (alternative A). | A separate contact-persons tab for one person. |

Takeaways for MTB3A:
1. **The business name stays the customer's name; the contact person is a second line** (Xero, Zoho, iCount). Documents carry the business name and number; the contact appears as "Attn." (לידי / لعناية) only if Basel wants it printed (open question).
2. **A Person / Business switch decides the labels**, not a long form (Zoho). The registry lookup (MUT-642) already fills a company's name from its number, so Business can prefill.
3. **Send after issuing is one dialog with the saved address prefilled and "add another"** (morning, Stripe, QBO). No editable subject or body.
4. **One ask, not two.** MUT-1590's page already makes Send the main button while unsent; the setting should only decide whether that Send opens by itself (alternative A), never add a second prompt.

Sources (web checks): [morning app listing](https://apps.apple.com/us/app/%D7%9E%D7%95%D7%A8%D7%A0%D7%99%D7%A0%D7%92-%D7%A9%D7%9C-%D7%97%D7%A9%D7%91%D7%95%D7%A0%D7%99%D7%AA-%D7%99%D7%A8%D7%95%D7%A7%D7%94/id6444256065), [morning magazine on English tax invoices](https://www.greeninvoice.co.il/magazine/accounting/english-tax-invoice/), [Xero product ideas: email addresses per transaction](https://productideas.xero.com/forums/967130/suggestions/44960884?page=4), [Workato: Xero add person to contact](https://docs.workato.com/en/connectors/xero/add-person-contact), [Make: send Xero invoice to multiple emails](https://www.make.com/en/blog/send-invoice-to-multiple-emails-xero).
