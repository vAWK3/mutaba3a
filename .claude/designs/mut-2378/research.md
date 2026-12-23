# MUT-2378 · Research (short, 2026-12-22)

## A second ask without pressure

- **NN/g on shaming users** (opened): decline with a plain "No thanks"; criticises accept links that are bigger and brighter than the decline; the offer must say honestly what the person signs up for. <https://www.nngroup.com/articles/shaming-users/>
- **deceptive.design, confirmshaming** (opened): wording a decline so the person feels bad about it is a deceptive pattern. <https://deceptive.design/types/confirmshaming/>
- No good source was found on how known apps ask a second time for marketing email. No app is cited as a model.

**Taken:** plain decline, two buttons of the same weight, the real contents in two short rows, shown once.
**Avoided:** a countdown, a shaming decline, a small grey "skip", a pre-ticked box, a repeat ask.

## Israel's Communications Law, section 30A (facts for the lawyer, no conclusions)

Opened: Amendment 40 as published in 2008 (<https://fs.knesset.gov.il//17/law/17_lsr_299991.pdf>) and Kol Zchut's page on the law (<https://www.kolzchut.org.il/he/פיצוי_בגין_משלוח_דברי_פרסומת_ללא_הסכמה_של_הנמען_%28חוק_הספאם%29>). Later amendments were not checked.

- 30A(b): no advertisement by fax, automatic dialling, electronic message or SMS without the recipient's explicit prior consent, in writing, an electronic message included.
- 30A(b) also says a single approach to a recipient **that is a business**, by one of those means, offering to agree to receive advertisements, is not a breach. Our ask is a screen inside the product, not a message.
- 30A(d): a person who agreed may refuse at any time.
- Kol Zchut lists an internet confirmation among the ways to consent.

**Questions for the lawyer:** (1) is a tap on "Yes, email me", with "Marketing emails to {address}" above it, explicit consent in writing; (2) does asking again on the next screens after the box was left off raise any problem; (3) are "Don't miss…" and the offers row acceptable next to a consent.

## What `marketing_email` sends today (read in the code)

| Mail | Who gets it | State |
|---|---|---|
| Product news, at most monthly | everyone with a yes | `product_news_mail = true` in production.tfvars. Basel approves and sends each issue; whether any issue has gone out was not checked |
| Come-back offer | only people whose **paid** plan ended 30 to 44 or 90 to 104 days ago | on (`comeback_mail_enabled = true`). Not something to promise a new account |

Not on this consent: the weekly guide (MUT-2053, Backlog, planned with its own switch), monthly summary, daily check-in, service mail.

A real offer exists: the launch coupon, 50% off a yearly plan's first year, until 2027-02-21 (`docs/operations/before-release.md`; the live coupon itself was not checked). It shows in Billing and **no mail carries it**, so today "offers by email" would be an empty promise to a new account. Hence the inbox question.
