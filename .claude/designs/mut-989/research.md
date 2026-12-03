# MUT-989 Payroll for accountants: research

epic-ops planner plan-mut-989-mac2, 2026-12-03. Time-boxed (≤20 min web). Patterns only; nothing copied.
**V** = read on a live page this session; **U** = secondary source or not verified, must be checked with a
practising accountant or lawyer before the flag turns on.

## 1. The person's life

- **The accountant** (payroll bureau or a small office doing "שכר" for 10–60 small businesses). Once a month, between
  the 1st and the 9th, they run payroll in their own software (Hilan, Michpal, Synerion, Shiklulit, or an Excel
  template) and export one PDF per employee or one combined PDF per client. Today they chase start-of-job papers
  (ID copy, Form 101, bank letter) over WhatsApp, then send payslips back as a zip or a WhatsApp file per client.
  Nothing tells them which client's month is done. Desktop, two monitors, many files open.
- **The owner** (a café, a clinic, a small shop with 1–15 employees). Receives the payslips and forwards each one to
  the employee by WhatsApp or prints it. When someone is hired, the owner photographs the ID and Form 101 on the
  phone and forwards it to the accountant. Phone first, interrupted, often at the counter.
- **The employee** gets a WhatsApp from the owner: "send me your ID and the 101". They photograph papers on their
  phone. Often Arabic speakers working for Hebrew paperwork (Form 101 is Hebrew/Arabic/English on gov.il).

Cost today: lost papers, payslips sent to the wrong employee in a group chat, no record of what the accountant
received, personal data (IDs, bank letters, salaries) sitting in WhatsApp chats forever.

Usage data: none. This is a new surface. PostHog/Sentry have nothing to read for payroll; the accountant desk
(MUT-762) is in progress, so no desk usage numbers are claimed here.

## 2. Similar apps (patterns)

| App | What the flow does | Take / avoid |
|---|---|---|
| Malafat HR Desk (our own, crm-platform `41-43`) | Employee under a client, onboarding and termination checklists from a versioned template, guest upload link per employee, items Pending → Uploaded → Confirmed / N/A. | Take the model whole. Avoid: it keeps an optional plaintext `token` beside the hash, and guest uploads write no audit row (MAL-605). |
| Hilan / Michpal employee portals (IL payroll software) (U) | Employees log in to see payslips and Form 106; the employer uploads nothing by hand. | Phase 2 shape for MUT-1001; v1 must not compete with the payroll engine. |
| Gusto / Rippling onboarding (U) | New hire gets a link, fills a checklist one document at a time on the phone, progress shown as "2 of 5". | One item per screen on the phone, camera first, progress count. |
| Deel / Remote document vault (U) | Documents grouped by hire / during / exit; expiry badges. | Two groups only: start and leaving. No expiry tracking in v1. |
| Xero Payroll / QuickBooks payslip filing (U) | Payslips listed by pay period; "sent" state per employee. | Month as the row key; status per month on the accountant side. |
| Accountant bulk-upload tools (IL "פיצול תלושים" utilities) (U) | Drop one combined PDF; split by the ID number found on each page; review unmatched. | MUT-997 exactly; the review step before anything is saved. |

## 3. Rules that matter (Israel first; Palestine and Jordan not in v1)

1. **Form 101** (employee tax card): filled by the employee within 7 days of starting, with a copy of the ID card and
   its appendix (ספח); filled again each tax year. gov.il service page `itc101` (V, via search summary). *Product
   consequence:* Form 101 is a **yearly** item, not one-time. v1 keeps it on the start checklist; a yearly re-ask is
   *later* (question in the decision item).
2. **Form 161** (notice of leaving): since 2024-01-01 the new Form 161 is mandatory on leaving; the employer fills parts
   A and C. gov.il `notice-of-retirement` (V, via search summary). → leaving checklist.
3. **Digital payslips need the employee's written consent** (Wage Protection Regulations (special ways to deliver
   payslips) 5777-2017); the employee may withdraw; a hard copy must be obtainable for **7 years** (U: Mondaq 2017,
   FBC law firm). → Phase 2 (MUT-1001) records consent before any payslip goes to an employee. v1 only files payslips
   for the owner, which needs no consent.
4. **Retention:** 7 years is the common figure for employment records and payslips (U: Payoneer, Safeguard guides;
   income-tax bookkeeping rules are also 7 years, U). **Not settled** → decision item, recommendation 7 years after
   the employee left.
5. **Privacy Protection Law, Amendment 13**, in force 2025-08-14; Data Security Regulations 5777-2017 still apply;
   higher fines and access logging expected (V: Library of Congress note; IAPP). Whether an ID number is "especially
   sensitive" under Amendment 13: **not verified**. We treat it as sensitive anyway (sealed field, audited reads).
6. **Palestine** (Labour Law 7 of 2000) and **Jordan** (Labour Law 8 of 1996): no record-keeping article verified in
   the time box (U). The checklist template is keyed by jurisdiction so `PS` and `JO` lists can come later; v1 ships
   `IL` only.

## 4. Content (words)

- Arabic first. Use the words accountants in Israel's Arab towns use: **قسيمة راتب** (payslip, colloquial "تلوش" is
  common speech but not written UI), **موظفون**, **نموذج 101**, **نموذج 161**, **رسالة تأكيد حساب بنكي**.
- Hebrew: תלוש שכר, עובדים, טופס 101, טופס 161, אישור ניהול חשבון.
- English: Payslip, Employees, Form 101, Form 161, Bank account letter.
- Months by Levantine names (getLocale), e.g. "تشرين الثاني 2026".

## 5. Steal / avoid

1. **Steal** Malafat's versioned checklist template (keyed by jurisdiction + version) so a later change never rewrites
   an existing checklist.
2. **Steal** onboarding links: one item per screen, camera first, "2 of 5" progress (Gusto pattern).
3. **Steal** the bulk split with a confirm step before saving (IL split utilities).
4. **Avoid** Malafat's plaintext token column and its missing guest-upload audit row.
5. **Avoid** employee portals and logins in v1 (consent law, support load): phase 2.
6. **Avoid** any salary figure in our database, pushes, mail or logs: we store the payslip file, never its numbers.

## Sources

- https://www.gov.il/he/service/itc101 (Form 101)
- https://www.gov.il/he/service/notice-of-retirement (Form 161)
- https://www.kolzchut.org.il/he/טופס_101
- https://www.mondaq.com/Article/623012 (electronic payslips, 2017)
- https://www.fbclawyers.com/news/legal-update-labor-relations-july-2017/
- https://www.loc.gov/item/global-legal-monitor/2025-11-17/israel-amendment-to-privacy-protection-law-goes-into-effect/
- https://iapp.org/news/a/israel-marks-a-new-era-in-privacy-law-amendment-13-ushers-in-sweeping-reform
- https://faolex.fao.org/en/documents/LEX-FAOC228232/labour-law-no-7-of-2000-pse-2000 (Palestine, not read in full)
- Malafat `crm-platform/packages/db/prisma/schema/41-employee.prisma`, `42-employee-checklist.prisma`, `43-hr-template.prisma`
