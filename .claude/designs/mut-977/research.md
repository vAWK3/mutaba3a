# MUT-977 Accountant messages: research

Planner: epic-ops plan-mut-977-mac2, 2026-12-03. Web research was time-boxed to 15 minutes, so the competitor
notes below are short. Each one says where it came from. Nothing here was checked on a live product page.

## 1. The person's life

**The accountant (sender).** A one- or two-person office in the Triangle, the Galilee or East Jerusalem with
40 to 400 small-business clients: licensed dealers, exempt dealers and a few companies. They work at a desktop
during office hours, Sunday to Thursday, and use their phone in the evening. Today they chase clients on their
**personal WhatsApp**, one chat at a time: "send me the receipts for 9–10", "VAT is due on the 15th", "the office is
closed for the holiday". They copy and paste the same text 40 times and change the name by hand, or they post to a
WhatsApp broadcast list that shows no names and no delivery state. Costs: an hour or two at each period end;
clients who never see the message; the accountant's private number exposed late at night; no record of who was told.
They aren't technical. "Template" and "variable" are not their words.

**The client (receiver).** A business owner on the phone, between jobs, mostly Arabic. They already have MTB3A because
the accountant provisioned the account (MUT-762) or invited them to it (MUT-558). They want to know what to do and by when, in one
glance, without opening a thread they must answer. They don't want their accountant pinging them at 22:00, or a
lock screen that shows an amount or a client's name to whoever is next to them.

**Usage today.** MUT-614 (ask for missing receipts) and MUT-613 (period ready) are merged but behind flags, and
`ACCOUNTANT_PROVISIONING`/`VAT_PERIOD_REMINDERS` are dark in production. So there is **no PostHog or Sentry signal
yet** for accountant-to-client messaging. Mac-2 has no PostHog session for this repo, and no numbers are made up here.
The success events in the Shape section are new.

## 2. Similar apps

| App | Flow (from help-centre pages) | Take | Avoid |
|---|---|---|---|
| **TaxDome** (US, accounting practice mgmt) | Firm templates for chat, email and SMS. Bulk send to a filtered client list. **Shortcodes** fill in client data. A bulk chat can be **scheduled**. No attachments in bulk. Templates also run as pipeline automations. [help.taxdome.com/article/1451](https://help.taxdome.com/article/1451-communication-bulk-actions), [shortcodes](https://help.taxdome.com/article/594-shortcodes-basic-applying-shortcodes) | One template library used for one-off and bulk sends. Schedule on the same compose screen. | Shortcodes are typed as `[CONTACT_FIRST_NAME]`, which non-technical users get wrong. We use chips instead. |
| **Canopy** (US) | Bulk email from the client list. The To: line shows the **recipient count**. Clients with no email are **flagged and left out** with a notice. Capped at **250 emails/day**. [support.getcanopy.com/…/9375970](https://support.getcanopy.com/en/articles/9375970-send-bulk-emails) | The count up front. Missing data shown before the send, with a per-client choice. A daily abuse cap. | A pop-up that interrupts the flow. Our Check step shows these inline instead. |
| **Karbon** (practice mgmt) | Merge fields in email templates, country-dependent tax-id fields. Users in the community ask for bulk send and use Gmail/Outlook for it. [help.karbonhq.com/…/7157070](https://help.karbonhq.com/en/articles/7157070-karbon-merge-fields-for-templates) | Country-aware fields (our VAT period and due date come from the IL pack). | Leaving bulk send to Outlook. |
| **Gmail mail merge** | A missing merge value is an **error** for that recipient. The fix is to fill it in or remove the person. [support.google.com/mail/answer/12921167](https://support.google.com/mail/answer/12921167) | Name the recipients with missing values before sending. | Blocking the whole send for one missing value. |
| **Mailchimp / general merge tags** | Fallback values for empty merge tags (the general practice in the merge-tag results). | Drop an empty variable so the sentence still reads (Malafat's rule, the epic's decision). | A fallback like "Dear Customer". It reads robotic in Arabic. |
| **Malafat Broadcast (MAL-468) + Saved replies (MAL-473)** (ours) | One compose to many people, per-recipient delivery row, retry one, filters stored with the broadcast, saved replies with versions. Code: `Malafat/dev/web/crm-platform/packages/core/src/features/messaging/application/broadcast.ts`, `domain/saved-reply.ts`. | Port the pure fill function and the per-recipient row shape. The "no recipient list in scope where a message is written" structure means no client ever sees another. | Importing across repos. Malafat is Next.js plus its own Prisma, so we port the code, not depend on it. |
| **WhatsApp Business broadcast lists** (what accountants use now) | Up to 256 contacts. Only people who saved your number receive it. No delivery view per person in bulk. | Familiar mental model: "one message, many clients". | No per-person state, and no schedule. |
| **WhatsApp Cloud API utility templates** | Positional `{{1}}` variables, Meta approval, billed per delivered template. Israel utility rate is about **$0.005–0.006** per message in 2026 (third-party rate pages: [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing), [ManyChat](https://help.manychat.com/hc/en-us/articles/14281380243740)). Not verified on Meta's own rate card. | Utility category by default, and our starters drafted as utility templates (MUT-979). | Marketing category: it costs more and is more likely to be rejected or reported. |

## 3. Content

- **Words.** "Message" (رسالة), "Ready-made" (جاهزة), "My messages" or "My templates" (رسائلي). Variables show as chips
  labelled with the thing itself (اسم العميل، اسم المصلحة، موعد تقديم الضريبة), never as `{{ }}`.
- **Starters** (MUT-979): six utility messages that read like the accountant wrote them. Short, one action, a date
  when there is one, no amounts. The full ar/en/he deck is in `ux.md` §6.
- **Arabic first.** The accountant addresses the client in the second person, warm but professional, with no MSA stiffness:
  «مرحبا {اسم العميل}، أرسل لي فواتير فترة {فترة الضريبة} حتى …». Levantine month names come from `getLocale` (ADR-354).
- **Push.** The lock screen never shows the message: «رسالة جديدة من محاسبك». The text can hold names, so
  only the app shows it (Basel's lock-screen rule).

## 4. Steal / avoid

1. **Steal:** chips, not typed shortcodes (TaxDome's weak point).
2. **Steal:** the recipient count and the "missing data" clients shown before sending, each with a per-client choice (Canopy, Gmail).
3. **Steal:** one library for templates, used for one-off and bulk sends, and schedule on the same flow (TaxDome).
4. **Steal:** a per-recipient delivery row and retry for one person (Malafat MAL-468).
5. **Steal:** a daily abuse cap (Canopy's 250/day), plus our per-client cadence rule.
6. **Avoid:** a reply box or thread. Replies make the accountant on call (Basel: one-way).
7. **Avoid:** the message text on the lock screen. Avoid a marketing tone or a "Dear valued customer" fallback.
8. **Avoid:** WhatsApp through an MTB3A number (Basel), and the marketing template category.
