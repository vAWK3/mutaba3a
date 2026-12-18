# MUT-2274 research: one "How to pay" page for the customer

Planner, 2026-12-18. Extends MUT-2005 research (`.claude/designs/mut-2005/research.md` on `plan/mut-2005`, section "keep customers paying"). Nothing here was re-verified on a live page today; rows marked [known] come from that earlier research or from product knowledge, and builders must not quote competitor text.

## The person's life

- **The business owner** (freelancer, small office, the livestock-farm pilot): sends a reminder from the phone between jobs (MUT-2006 W1). Today the customer replies "what's your account number?", and the owner types the bank details again in WhatsApp, often from memory or a photo of a cheque book. Each round trip costs a day of payment.
- **The customer** (another business's bookkeeper, or a private person): opens the link on a phone, inside WhatsApp's in-app browser or mail. They want one thing: how to pay this, now, with the amount in front of them. They copy an account number into their bank app (Israeli bank apps need bank, branch, account, beneficiary name), or tap a Bit/PayBox phone number, or call, or drive to the office with a cheque or cash.
- **What they do today instead**: bank details in a WhatsApp message (re-typed per customer), bank details printed at the bottom of the invoice PDF (MTB3A does this since MUT-1607 for the one printed account), a photo of a cheque book, "call me".

## Similar apps (patterns only)

| App | How the "how to pay" moment works | Steal | Avoid |
|---|---|---|---|
| Morning (Green Invoice), IL [known] | Document page link with a "pay" button when the business connected a clearing provider; bank details printed on the document. Reminders carry the document link. | One link per message; the pay button only when a provider is connected. | Bank details only inside the PDF: copying from a PDF on a phone is painful. |
| iCount, IL [known] | Payment page per document through its own clearing; reminders (Nudnik) link to it. | Pay button straight under the amount. | Paid module; clearing lock-in. |
| Stripe hosted invoice page [known] | One page: amount due, due date, card / bank transfer (virtual account details with copy buttons), download PDF. | Copy button per field (account, reference), not one block; amount + due date on top. | Nothing for offline methods (cash, cheque). |
| Square / Wave / Zoho Invoice [known] | Customer portal page: amount, pay online, "other ways to pay" note field (free text). | Business contact block (phone, address) at the end. | Free-text "other ways" note (it becomes an explainer paragraph). |
| Linktree-style "payment links" pages, PayPal.me [known] | One personal page listing ways to pay. | One stable page the owner can share anywhere. | A page with no amount: the customer still asks "how much?". |
| Google Maps / Apple Maps deep links | `https://www.google.com/maps/search/?api=1&query=` opens the native app on both platforms. | Use the universal maps URL, no embedded map (no third-party script on a page that holds bank details). | Embedded map iframes (cookies, tracking, CSP holes). |
| Israeli bank apps (Hapoalim, Leumi, Discount) | A transfer needs bank number, branch, account, beneficiary name; IBAN for foreign transfers. | Field-by-field copy in this exact order. | |
| Bit / PayBox | Pay to a phone number. | Worth a later method row ("Bit to 05x…"), data-shaped like the others. Later, not v1. | |

## Content

- Section titles in the customer's language only: ar «طرق الدفع» (he «דרכי תשלום», en "Ways to pay"). Each method is a label + value + one action (Copy, Call, Open in Maps, Pay). No sentences.
- Bank labels the customer's bank app uses: ar «البنك · الفرع · رقم الحساب · اسم صاحب الحساب · IBAN», he «בנק · סניף · מספר חשבון · שם המוטב · IBAN».
- Reminder text: one line naming the link («للاطلاع والدفع: {link}»), the methods are never spelled out in the WhatsApp text (bank details in chat history are the thing we replace, and the text is editable by the person anyway).

## Steal / avoid

1. Steal (Stripe): amount and due on top, then methods, each field with its own Copy.
2. Steal (Morning): Pay button only when a payment link exists; nothing greyed out or "coming soon" otherwise.
3. Steal (Square): business phone and address last, tap to call / open maps.
4. Avoid (Square/Wave): a free-text "other ways to pay" paragraph. Methods are typed rows.
5. Avoid (embedded maps): no third-party map script on the page; a maps URL opens the person's own app.
6. Avoid (PayPal.me): a page with no amount. The page sits on the statement, so the amount is always there.
