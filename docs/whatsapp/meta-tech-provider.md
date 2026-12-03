# Meta Tech Provider and Embedded Signup for accountants (MUT-986)

Spike for MUT-977 (accountant messages, MUT-987/988) and MUT-1081 (accountant WhatsApp inbound receipts). Research on 2026-12-03 from Meta's own docs; nothing was signed up for, no keys were created. Every claim links a Meta page, or says "third party, unverified" or "not stated by Meta".

## Recommendation: go, with three conditions

**Go.** Nothing found blocks it: an accountant can connect their own WhatsApp Business account through Embedded Signup, keep the WhatsApp Business app on the same number (coexistence), and pay Meta directly for the messages. Barmajiyat pays Meta nothing for the accountant's messages.

Conditions:

1. **Lead times are Meta's and Basel's, not ours.** Business verification and the Tech Provider app review gate every build step after the connection. Start them first (Barmajiyat's own paperwork, about a day of work). Meta states no business-verification time; app review is stated at about 24 hours on average.
2. **Submit only four of the six starters to Meta as UTILITY.** Meta approves a template as MARKETING when its content is marketing, and bills the higher rate. "Happy holidays" is a greeting and will be MARKETING; "new tax rule" is borderline. Receipts, VAT due, documents missing and office closed are account or obligation notices and fit UTILITY. See "Templates".
3. **One Meta onboarding for MUT-977 and MUT-1081.** One Meta app, one Embedded Signup, one webhook endpoint. MUT-1081 adds only the inbound subscription and the number-to-profile map.

Open items that need Basel or an unverified source (none blocks the go): the Palestine price (see Billing), whether coexistence is offered in every market we need (Meta lists no country limits on its coexistence page), and the business-verification lead time.

## Steps: owner, lead time, feasible

| # | Step | Owner | Lead time | Feasible | Source |
|---|---|---|---|---|---|
| 1 | Meta business portfolio for Barmajiyat, with the app owner roles | Basel | minutes | yes | [Tech Provider onboarding](https://developers.facebook.com/docs/whatsapp/solution-providers/get-started-for-tech-providers) |
| 2 | Business verification (name, address, phone, email, website; documents if Meta can't find the business) | Basel (documents), Barmajiyat | not stated by Meta; third party, unverified: days to a few weeks | yes | same page: verification must be done before app review starts |
| 3 | Create the Meta app with the WhatsApp use case; app icon, privacy policy URL, category | Engineering | 1 day | yes | same page |
| 4 | Accept the Tech Provider terms in the business portfolio | Basel | minutes | yes | [Embedded Signup overview](https://developers.facebook.com/docs/whatsapp/embedded-signup/overview) (the Integration Helper needs them accepted) |
| 5 | App review: Advanced access to `whatsapp_business_management` and `whatsapp_business_messaging`; one screen recording per permission (a template created; a message sent and received in WhatsApp), a written explanation each | Engineering records, Basel submits | about 24 hours on average per Meta; plan a week for one rejection round | yes | [App review](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/app-review.md) |
| 6 | Embedded Signup configuration (Facebook Login for Business config, the feature type for coexistence, webhook fields) | Engineering | 1 to 2 days | yes | [Embedded Signup overview](https://developers.facebook.com/docs/whatsapp/embedded-signup/overview), [coexistence](https://developers.facebook.com/docs/whatsapp/embedded-signup/custom-flows/onboarding-business-app-users) |
| 7 | Access verification, which raises the onboarding limit from 10 to 200 new accounts per rolling 7 days | Basel | not stated by Meta | yes; not needed for a pilot | [Embedded Signup overview](https://developers.facebook.com/docs/whatsapp/embedded-signup/overview) |
| 8 | Webhook endpoint (one for the app): HTTPS with a valid certificate, GET verify with the verify token, HMAC check on every POST | Engineering (MUT-987) | 1 day | yes | [Webhook endpoint](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint.md) |
| 9 | Per accountant: they click Connect, sign in to Facebook, pick or create their WhatsApp Business account and number, add a payment method | The accountant (we guide) | 10 to 30 minutes if the number is ready | yes | [Embedded Signup overview](https://developers.facebook.com/docs/whatsapp/embedded-signup/overview) |
| 10 | Per accountant: display name approval and template submission | The accountant submits, Meta reviews | templates: up to 24 hours | yes | [Message templates](https://developers.facebook.com/docs/whatsapp/business-management-api/message-templates) |

Embedded Signup versions 2 and 3 end on 15 October 2026: build on the current version only.

## What Barmajiyat needs from Meta (the ticket's questions)

**App review.** Two permissions at Advanced access, each with its own screen recording and written explanation (screenshots are not accepted). Meta warns that asking for permissions the app doesn't need is a common rejection reason; ask for only these two. Review time per Meta: about 24 hours on average, and it can start before Embedded Signup is fully built. [App review](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/app-review.md). Without Advanced access, calls on accounts we don't own fail with error 200.

**Tech Provider (not Solution Partner).** A Tech Provider uses business tokens only and the onboarded customer adds their own payment method to their own account, which is the model Basel wants. A Solution Partner needs a credit line and shares it with customers; we don't. [Embedded Signup overview](https://developers.facebook.com/docs/whatsapp/embedded-signup/overview). Above 200 new accounts a week Meta asks the provider to become a Meta Business Partner; far above our volume.

**Coexistence (the accountant keeps the WhatsApp Business app on the same number).** Yes, supported, with these facts from [Meta's coexistence page](https://developers.facebook.com/docs/whatsapp/embedded-signup/custom-flows/onboarding-business-app-users):

* The customer needs WhatsApp Business app 2.24.17 or newer; our Embedded Signup runs with the coexistence feature type and session logging.
* Messages sent through the Cloud API show in the app. Messages sent from the app reach us as `smb_message_echoes` webhooks. Clients' replies arrive in **both**: the app on the accountant's phone, and our webhook.
* History: up to 180 days of chats, one sync, within 24 hours of connecting; media ids only for the last 14 days.
* Not supported on a coexistence number: group chats, broadcast lists (read-only), calls, status, catalogs, quick replies, labels, business profile, away and greeting messages.
* The number is fixed at 20 messages per second (far above our need). Messages sent from the app are free and don't open a Cloud API window.
* Offboarding is done by the customer from the app, which sends us a `PARTNER_REMOVED` webhook.
* Not stated by Meta: country limits. Check one Israeli and one Palestinian test number before building MUT-987 on this (the first task of MUT-987).

**Billing.** Since 1 July 2025 Meta bills per delivered template message, by category and the recipient's country code. Charges go to the Messaging account that sent them, which is the accountant's own, with their own payment method; we are not billed. Utility messages sent inside an open 24-hour service window have been charged at the published rate since 1 October 2026. Each number gets 1,000 free service (reply) messages a month. Rates change only on the first day of a quarter, with at least one month's notice. [Pricing](https://developers.facebook.com/docs/whatsapp/pricing).

* **Israel** is its own market on the rate card. Third party, unverified: about USD 0.0053 per utility message and about USD 0.0353 per marketing message from October 2026 ([a pricing tool](https://www.useinvent.com/whatsapp-pricing/israel)); the planning figure of USD 0.005 to 0.006 agrees. Read the exact figure from Meta's CSV rate card before telling an accountant a price.
* **Palestine** is not listed by name in Meta's pricing page; unlisted countries fall under "Other". Meta does not say so explicitly for Palestine: unverified. Same check: read the CSV.

**Templates.**

* Created by the accountant's own account through the API (up to 100 an hour), reviewed automatically, up to 24 hours. Only APPROVED templates can be sent. [Message templates](https://developers.facebook.com/docs/whatsapp/business-management-api/message-templates).
* Arabic (`ar`), Hebrew (`he`) and English (`en`) are supported languages. Meta doesn't translate: one template per language, each counts toward the limit (250 for an unverified portfolio, up to 6,000 verified). [Languages](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/supported-languages.md).
* Variables are positional (`{{1}}`) by default, named is possible; each needs an example value at creation. The 1024-character body limit is **not stated** on Meta's templates page; our starters keep to it anyway (MUT-979's tests).
* Category: Meta checks the chosen category against the content. A template submitted as UTILITY that is marketing in content is approved as MARKETING (rule effective 9 April 2025), and existing utility templates can later be re-categorised with one day's notice, billed at the new rate. A rejection can be `INCORRECT_CATEGORY`; a review can be requested within 60 days. Utility means non-promotional and tied to the user's own account or request (examples: payment reminder, account update, privacy policy update). [Categorization](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-categorization.md).
* **Fit of our six starters** (docs/accountant-messages/starters.md): receipts, vatDue, missingDocs and officeClosed fit UTILITY. newRule is borderline (it is informational about the client's obligations; Meta's essential examples include a privacy policy update). holiday is a greeting and will be MARKETING; offer it on WhatsApp as MARKETING or not at all, and show the accountant the category before they submit.
* Webhooks: `message_template_status_update` (approved, rejected, paused) and `template_category_update` (`previous_category`, `new_category`). Misuse can rate-limit or restrict utility templates (warning first, then a restriction of 7 days, 30 for repeats), which turns the account's utility templates into marketing for that time.

**Webhooks.** One callback URL per Meta app (set in the app dashboard; it can be overridden per account or number). Each POST carries `X-Hub-Signature-256`: HMAC-SHA256 of the raw body keyed with the app secret, compared after `sha256=`. Answer 200. Meta retries a failed delivery at once and then with decreasing frequency for 7 days, then drops it, and may batch up to 1,000 updates in one POST, so MUT-987 must verify the signature, deduplicate and answer fast. The customer's account must be subscribed to the app; Meta's page doesn't describe the per-account scope in detail (MUT-987 proves it on a test account). [Webhook endpoint](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint.md).

**Tokens.** A Tech Provider uses a Business Integration System User token per onboarded customer, obtained by exchanging the code Embedded Signup returns. [Access tokens](https://developers.facebook.com/documentation/business-messaging/whatsapp/access-tokens.md). By default such a token never expires; it can be made to expire after 60 days with `set_token_expires_in_60_days`. Meta describes no refresh: we use the non-expiring default, store it encrypted (the CMEK pattern, ADR on MUT-381), and treat a customer removing the app (Business Settings, Connected apps) as the revocation, which shows as an authorization error and a `PARTNER_REMOVED` or `account_update` webhook. [Facebook Login for Business](https://developers.facebook.com/docs/facebook-login/facebook-login-for-business).

**Opt-in.** Meta permits business-initiated messages only to people who gave their number and opted in to receive messages from the business, by whatever method the business chooses and lawfully; opt-out requests must be honoured. Meta states no wording and no record-keeping format. [WhatsApp Business Messaging Policy](https://whatsappbusiness.com/policy/). MUT-988 stores who recorded the opt-in and when, and honours STOP as a mute (plan.md decisions B and E). The legal opinion on Israeli consent and spam rules is outside this spike (lawyer question, MUT-978).

## Shared with MUT-1081 (inbound receipts), reusable unchanged

* The Meta app, business verification, Tech Provider status and app review (the same two permissions cover receiving media).
* Embedded Signup and the per-accountant connection record: WABA id, phone number id, encrypted token (MUT-987).
* The single app webhook endpoint and its signature check; 1081 adds the `messages` field subscription and the mapping of a sender's number to a client profile.
* Coexistence: the accountant's app and our system both see a client's reply, so receipts a client sends to the accountant's number arrive at our webhook as media messages. Media downloaded by id has no stated lifetime on the pages read; fetch it at once and store it (1081). History sync gives media ids only for 14 days.
* The accountant's payment method on their own account (replies inside the service window are free up to the monthly allowance).

## What we still do for an accountant during setup (Basel's "offer support")

* A short checklist screen in the portal: have the number ready (not already on another WhatsApp Business API provider), a payment method in Meta Business Suite, the WhatsApp Business app updated.
* Review the first connection with them (a screen share): choose the right business portfolio, display name, coexistence consent.
* Submit the first templates with them and explain the category result and price once.
* Watch the webhook for their account for the first week and answer a Meta rejection.

## Operator steps

Added to docs/operations/before-release.md under "MUT-986". They are Basel's, in order, and none starts any build work.

## Not verified here

Business-verification time; Embedded Signup per-account webhook subscription details; coexistence availability by country; Israeli and Palestinian utility prices from Meta's own rate card; the 1024-character body limit. Each has an owner above.
