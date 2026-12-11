# MUT-1368 Shape (epic-ops planner, 2026-12-11)

Kept below Basel's epic text in Jira. Decisions already made by Basel are marked **decided** with their source; recommendations waiting for him are marked *pending Basel*.

## Problem

An accountant who uses MTB3A has two lives in it today, and neither is whole. As an accountant they see clients' books through a read-only grant that belongs to one login, so the office's partners, auditor and data-entry clerk cannot share the work, and nobody can record or fix an entry for a client. As a business, the office is a profile like any other, but a business only gets a team when an operator switches on the "firm" flag, the plans call the same thing Business and Firm, and the office's fees to its clients live outside the books it keeps for them. The epic makes one account carry both lives: the office is a Business profile, its staff are that business's members, its clients' books are where it works, and each client book is linked to the office's own customer so the office can bill it.

## Who it's for

1. **The accountant office** (pilot: 2 partners, each an עוסק מורשה, in a partnership; an auditor; a data-entry clerk; an admin). Works mostly on the web, all day, across dozens to hundreds of clients.
2. **Every business owner who wants a team** (bookkeeper, submitter), today blocked on an operator's firm switch.
3. **The client of an accountant**, who sees entries the office records for them.
4. **New sign-ups**, who start on a 30-day Business trial.

## Jobs

- When I start my workday at the office, I want to see my clients and what each needs from me, so I can open the right book and work in it.
- When a client sends receipts on WhatsApp, I want to record and fix their expenses in their book myself, so their books are right without waiting for them.
- When the month or the two-month VAT period ends, I want to bill each client the fee we agreed (monthly, every two months, yearly, or per service), so the office gets paid without a second system.
- When a colleague joins or leaves, I want to add or remove them and say who looks after which client, so each client has one person responsible and only the right people open it.
- When I run my own business with a bookkeeper, I want to invite them myself, so I don't wait for anyone to switch a feature on.
- When my accountant records something in my books, I want to see that it was them, so I trust the books.

## Success, and the events that show it

- Offices with more than one person working the desk: `office_member_invited`, `office_member_joined`, `client_manager_set`.
- Writing for clients: `accountant_entry_recorded` / `accountant_entry_amended` (area, client id hashed), per office per week.
- Billing clients from MTB3A: `client_fee_set`, `client_fee_billed` (cadence), share of active clients with a linked customer (`client_customer_linked`).
- Business teams without an operator: `team_member_invited` from owners with `team_access`; zero `firm_request_*` after the change.
- Trial: `trial_started {plan: business, days: 30}` on sign-up, conversion at day 30.
Today (PostHog, last 30 days, project 304889): accountant activity is the pilot office only (2 accepts, 7 client message opens, 1 client created, 4 accountant plan offers shown). No usage baseline worth comparing; the pilot office is the baseline.

## v1 scope

1. One profile kind: Business. `firmEnabledAt` and the firm request retire; teams open by the owner's `team_access` flag (MUT-959, 960).
2. Plans: members and co-owners per tier (Starter 0/0, Solo 0/0, Business 2/2, Firm 5/3, Accountant 5/3), **decided** 2026-12-11. Firm is a person's plan (MUT-962). The Accountant plan: desk, client books uncapped, office books at Firm caps, subscribed at 0 (**decided**). Malafat covers only the connected profile, at Firm caps (MUT-1722, **decided**). 30-day Business trial on self-service and owner-invite sign-ups (MUT-1721, **decided**).
3. The office: the accountant's own Business profile; its owners are the partners, its members are the staff. Grants, client numbers, notes, numbering ranges move from the accountant login to the office (MUT-1540 decisions of 2026-12-09 still hold).
4. Account manager per client; staff open only the clients they manage; owners open all; alerts go to the manager, else the owners.
5. The office writes in client books: records and amends expenses, receipts, income, payments, customers (**decided**, overrides ADR-245 read-only). Every row it writes says who wrote it. Issuing tax documents for a client stays out (legal, Part C2).
6. Bill clients: a separate entry; each client book is linked to one customer of the office (**decided, top priority**); a fee per client with a cadence; billing creates owed income on the office's books.
7. Office books: the office profile in the chip, like any business (tertiary).

## Later

Issuing documents on a client's behalf (needs the client's Tax Authority connection and a legal read); per-staff permission levels beyond owner/staff; seat pricing; the real Accountant price (MUT-747, after the pilot, ~late Jan 2027); phone accountant UX beyond the essentials (Basel 2026-12-11: accountant mainly on web for now); fee billing that issues tax invoices in a batch.

## Out of scope

The Malafat repo (contract notes only); website and pricing page numbers beyond the plan table; accountant SMS.

## Risks

- **Write access is a security change** on live grants: a mistake leaks or corrupts a client's books. One gate, an allowlist per area, tests on every route.
- **Moving grants from a person to an office** is a live-data migration (pilot office's grants, client records, ranges). Reversible, verified per row.
- **Billing changes** on live subscriptions (Firm organisation binding, co-owner coverage). Before/after coverage counts.
- **Contract**: the phone still reads `firm`; two-step removal.

## Open product questions (recommended answer first)

1. *pending Basel* Existing grants on the day writing ships: become writing, with one notice to each client owner and a switch to turn it off in Sharing. Alternative: stay read-only until the owner turns writing on.
2. *pending Basel* A shared profile's coverage (MUT-839): covered by the best plan among its owners, not only the creator's.
3. *pending Basel* The auditor case: a staff member may be given "all clients" by an owner (no per-client manager needed). Alternative: managed clients only, as decided on 2026-12-09.
4. *pending Basel* An accountant with no business profile when the office ships: MTB3A creates the office profile for them from the office name given at accountant set-up.
5. *pending Basel* Billing a fee creates owed income only (the office issues its own invoice elsewhere or from Documents); a batch "issue all" comes later.
6. *pending Basel* With writing on, the office sees every expense of the client, not only those with a receipt (ADR-258's narrow lifts for writing grants), so it can find and fix what it recorded.
