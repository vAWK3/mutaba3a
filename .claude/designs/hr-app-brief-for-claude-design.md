# HR app: context brief for a new visual identity and design system

Status: working draft, 2026-12-12. Written for Claude Design. Name still open (MUT-1692): the working name is **HR** until Basel picks one. Current candidate recorded on MUT-1692: **مثول (Mathul)**, meaning formal "presence". Shortlist there: 3amal, Shughl, Rafeeq, Nawbati, مثول.

## 1. What the app is

An employer's own HR tool for a small or medium business in the Arab market. It keeps the company's employees, records their working hours, has a supervisor approve the month, sends the approved timesheet to the accountant, and closes each employee's month as paid with a payslip and proof of payment.

It is **a module of MTB3A's server, sold as an add-on**, not a standalone back office. Its server side lives in `mini-crm/server/src/hr/` beside `server/src/payroll/` (ADR-515). Its branded, employee-facing app comes later (MUT-1770, v3). Until then the surfaces are the MTB3A portal (desktop web) and the MTB3A phone app, plus Malafat's Work Hours screens for law firms (ADR-515 item 1).

### Who uses it

| Person | What they do | Where |
|---|---|---|
| Owner (business or firm) | Adds employees, sees who's working, sends the month, files payslips, attaches proof of payment | Portal (desktop) and phone |
| Supervisor | Approves or returns each employee's monthly timesheet; sees only their own team | Portal and phone; push and email on the 1st |
| Employee | Checks in and out, sees their own hours, requests a manual entry | Phone (MTB3A app now; own branded app in v3) |
| Accountant (office) | Receives the approved month on the office desk, files payslips | MTB3A portal (client book) |
| Employee who is also a Malafat user | Checks in from Malafat's Work Hours (Sader law firm, first customer) | Malafat web and Flutter |

Language is Arabic first and right to left, then English and Hebrew (ADR-077, ADR-354). Time is always 24-hour.

### The monthly cycle (ADR-516, the core of the product)

1. **1st of the month, 09:00 Israel time:** each employee's previous month becomes one timesheet. The supervisor gets a push and an email.
2. **Approval locks the month.** A later change is an amendment (who, when, why, before and after) and needs approval again.
3. **Send:** to the accountant office in MTB3A (appears on the desk), or by email as XLSX and PDF to an address the owner sets. Only approved months can be sent.
4. **5th of the month, 09:00:** a reminder if an approved month is unsent or a timesheet still waits. Shabbat or a holiday moves it to the next working day.
5. **Close:** the payslip is filed (by the accountant or the owner); any document can be the proof of payment; the month shows **Paid**. One status line per employee per month, from hours to paid.

Timesheet states: open, awaiting approval, approved, sent to accountant, payslip filed, paid.

### Scope by version

- **v1 (now):** employees (own record, supervisor or "No supervisor"), check-in and check-out, work-hours rules ported from Malafat (manual entries with approval, auto-close), the monthly cycle, send, close. Portal and phone. Payroll phase A: import the accountant's payroll software output, or the accountant files payslips (MUT-1761, MUT-1575, MUT-997).
- **v2:** weekly work schedule and overtime threshold, holidays (Israeli statutory plus each employee's religious holidays), leave with vacation balance, sick leave with doctor's note, shifts.
- **v3:** check-in kiosk on a shared tablet (PIN, paired device), branded employee app with its own store listing, employee onboarding and termination with documents.
- **v4:** MTB3A calculates pay itself, after consultation with the pilot accountant. A regulated product of its own.

Out of scope everywhere: Tax Authority reports 102, 106, 126 (later), and pension integrations.

## 2. How it ties to MTB3A

MTB3A is the suite's core (ADR-514). Malafat (legal), Sondok (POS) and HR are partner apps on top of it. The HR app should look like part of the same family, but it is its own product with its own name and store listing later.

**Shared with MTB3A, by design:**
- **Business profile:** the company every app attaches to. HR data belongs to a profile.
- **One employee table:** MUT-989's `Employee`, extended with an optional MTB3A user link, an optional Malafat user reference, a supervisor or "No supervisor", and active or ended. No second employee table in MTB3A, Malafat or the HR app (ADR-515 item 2).
- **Sign in with MTB3A:** the default sign-in for every app (MUT-1753, ADR-514 item 5). Employees sign in with their own MTB3A account, linked to their employee row.
- **One entitlement catalog:** the HR module is gated by the add-on key `hr.work_hours`, read from MTB3A's catalog by every app (MUT-1751).
- **Scopes:** HR's API scopes are `hr:read` and `hr:write`, plus `hr:checkin` for devices (MUT-1752).
- **Billing:** MTB3A bills every app; HR is an add-on on the business profile's subscription (MUT-1748).
- **Accountant office:** the approved month lands on the accountant's desk in MTB3A (MUT-1368 office model, payroll column of MUT-989).
- **Payroll money:** payslips and salary figures live in MTB3A (ADR-517); the salary expense posts to the books (MUT-1575, ledger MUT-1277).

**What HR does not own:** the books (MTB3A ledger), the business profile, sign-in, billing, or the accountant's desk.

**Malafat's role:** Malafat keeps its Work Hours screens as a thin UI over MTB3A's HR API (MAL-1686, MAL-1687), so Sader's staff keep using Malafat. Malafat's own HR Desk stays in Malafat for now (MAL-1692); a shared "HR management incl. legal" module is a think-through (MUT-1749).

**Partner status:** `HR` is a provider value in MTB3A's integration list next to `MALAFAT` and `SONDOK` (MUT-1750). The neutral code `HR` stays until the brand is chosen; the brand arrives with the name (MUT-1692).

## 3. Visual identity constraints

### Inherited from MTB3A (keep the family look unless Basel decides otherwise)

- **Brand v2 kit** (`docs/brand/README.md`): one look across the landing, portal and iPhone app. Tokens in `src/styles/brand/mutaba3a.tokens.json`; the web primitives in `mutaba3a-theme.css`; the Flutter theme in `mutaba3a_theme.dart`. The JSON is canonical.
- **Palette:** canvas `#FCF6ED`, surface `#FFFCF7`, ink `#392F4B`, secondary ink `#564E68`, primary (purple) `#795DBA`, primary hover `#5E439E`, lavender `#E0D7FF`, mint `#BAEBD4` with ink `#00513E`, rose `#FFCED5` with ink `#742B35`, peach `#FED4B9`, butter `#F6E8B3`.
- **AAA inks:** text clears 7:1 on every light ground. Purple as text uses `primary-hover`, never `primary`.
- **Type:** Thmanyah Sans for Arabic and Latin UI, Thmanyah Serif Display 700 for headings, IBM Plex Mono for figures. Plex has no Arabic, so words never go in Plex. The Thmanyah licence forbids modification and web-extraction, so the font files stay unmodified.
- **Loader and mark:** the bloom loader and the mark are MTB3A's. An HR identity would need its own mark, or the MTB3A mark with an HR lockup. That is a decision for Basel.
- **Motion:** spring and press tokens; zeroed under `prefers-reduced-motion`.

### Product rules (non-negotiable for the design)

- **Drawer-first:** adding and editing happen in drawers over the page, never on "create" pages.
- **Operate, not present:** HR is a daily-use tool for owners, supervisors and accountants. Scanning comes before expression: tables, rows, status lines, one accent.
- **Status chips:** Paid, Filed, Ongoing use mint; Unpaid, attention use butter; errors and money going the wrong way use rose. Colour never carries meaning alone; always pair with words.
- **Minimal copy:** write only what the person needs to act: a status, a date, a number, a label, an action. No explainer hints, no "how it works" sentences, no reassurance (Basel, 2026-11-26, all projects).
- **Icons:** only from the custom icon set; a missing icon goes to design, never a stand-in.
- **Arabic first, RTL, all three languages:** every surface opens in Arabic until the person chooses. Arabic and Hebrew must both fit the same layouts.
- **Light and dark:** both, following the OS.
- **Accessibility:** 3:1 for control edges, visible focus rings, reduced motion respected.
- **Basel approves UI before code:** no screen is built until Basel has approved its wireframe (wireframes first, three HTML alternatives for any UI, per MUT-1693).
- **Judged against:** the Apple design principles (`/apple-design`) for gestures, motion and restraint.

### Personal-data context that affects the visuals

Employee IDs, salaries and medical notes (sick leave, doctor's notes) are sealed. The design must not show them in previews, emails, notifications or logs. The email to a supervisor carries no hours and no names beyond what the supervisor may see.

## 4. Open decisions (do not resolve these inside the design)

1. **The name** (MUT-1692). Candidate: مثول. Basel picks. The Hebrew form is still missing.
2. **Separate app or add-on in MTB3A's brand** for the employee app (MUT-1770, "decide at shaping"). Options: separate Flutter repo like Sondok, or a flavour of the MTB3A app.
3. **How close the identity sits to MTB3A.** Same palette and type, a different mark and accent, or a full new palette. Claude Design should present options; Basel decides.
4. **Domain and store listing names** are deferred until the name is chosen (Basel: "we'll figure out the domain later").

## 5. Tickets (Jira)

HR epic: **MUT-1643** (Backlog). Children and related tickets, with their status when this brief was written. Tickets with label `hr-app` move to their own Jira project once the name is chosen (MUT-1763).

**Decided and done:** MUT-1687 (add-on or separate app brief), MUT-1688 (data boundary), both Done.

**Naming and brief:** MUT-1692 (name shortlist, Backlog), MUT-1693 (v1 scope, wireframes, QA scenarios, Backlog), MUT-1690 (Israeli rules: hours records, sick leave, Form 101 and 106, privacy; Backlog), MUT-1691 (research: how owners and accountants handle hours today; Backlog), MUT-1749 (HR management incl. legal, think-through; Backlog).

**v1 server:** MUT-1754 (employees with supervisor or "No supervisor"), MUT-1755 (work hours ported from Malafat), MUT-1756 (monthly timesheet closes on the 1st; approval locks), MUT-1757 (send to accountant; reminder on the 5th), MUT-1758 (close the month: payslip and proof of payment; Paid), MUT-1762 (import Sader's history; Backlog).

**v1 surfaces:** MUT-1759 (portal: Employees and Hours, drawers; Backlog), MUT-1760 (phone: check in and out, my hours, approvals; Backlog).

**Payroll (v1):** MUT-1761 (import the accountant's payroll software output, or the accountant files it; Backlog), MUT-1575 (file a payslip, read pay into a salary expense, say how it was paid; Backlog), MUT-997 (bulk payslip upload; Backlog), MUT-1001 (employees receive payslips by private link; phase 2; Backlog), MUT-1429 (Form 101 for new employees; Backlog).

**v2:** MUT-1764 (work days and schedule), MUT-1765 (holidays calendar), MUT-1766 (leave and vacation balance), MUT-1767 (sick leave with doctor's note), MUT-1768 (shifts).

**v3:** MUT-1769 (check-in kiosk on a shared tablet), MUT-1770 (branded employee app with its own name and store listing; Backlog), MUT-1771 (onboarding and termination with documents).

**v4:** MUT-1772 (MTB3A calculates pay; after the accountant consultation).

**MTB3A platform tickets the HR app depends on (suite plan, ADR-514):** MUT-1747 (suite platform epic, Planned), MUT-1750 (partner apps MALAFAT, SONDOK, HR; Planned), MUT-1751 (one add-on catalog and entitlements, `hr.work_hours`; Planned), MUT-1752 (partner scope model: `hr:read`, `hr:write`, `hr:checkin`; Planned), MUT-1753 (sign in with MTB3A; Planned), MUT-1748 (suite billing epic; Backlog), MUT-1176 (device credentials for kiosks and tills; Planned), MUT-1782 and MUT-1783 (grants and webhooks; Planned), MUT-1784 (portal sign-in screens; Planned).

**Payroll and ledger:** MUT-989 (payroll for accountants; epic, In Progress), MUT-1277 (general ledger; epic, Backlog), MUT-1290 (posting API for partner modules; Backlog), MUT-1689 (payroll posting contract; Backlog), MUT-1368 (business and firm become one, the accountant office; epic, Planned).

**Malafat side (in the Malafat Jira project):** MAL-1686 (Work Hours on MTB3A HR, web; Idea), MAL-1687 (Flutter Work Hours on MTB3A HR; Idea), MAL-1688 (move Sader's history and retire WorkSession; Idea), MAL-1692 (HR Desk stays in Malafat for now; Idea).

**Setup:** MUT-1763 (set up the HR Jira project like Sondok and move the hr-app tickets; Backlog).

## 6. Decisions and where they live

- **ADR-514** (suite: MTB3A is the core, HR is a partner app), **ADR-515** (HR is a module in the MTB3A server, one employee table, supervisor rules), **ADR-516** (monthly cycle timings and lock rules), **ADR-517** (payroll phase A: salary on the payroll month, not the employee). All in `.claude/DECISIONS.md` in `mini-crm`.
- **ADR-518 to ADR-520** (partner scopes, entitlements, sign in with MTB3A) are proposed on branch `plan/mut-1747` and not yet accepted.
- Earlier HR decision: MUT-1643 comments and the suite plan page in Confluence (MTB3A "Suite plan: MTB3A as the core, with Malafat, Sondok and HR as partner apps (2026-12-12)").

## 7. What Claude Design should produce

1. A **naming-neutral** identity system for the HR app: a working name slot, so the lockup can be swapped when Basel picks.
2. **Two or three options** for how closely it sits to MTB3A's palette and type (see open decision 3). Each with light and dark, Arabic, English and Hebrew samples.
3. A **token file** in the same shape as `mutaba3a.tokens.json`, so the web and Flutter ports can be derived from it.
4. **Component patterns** for the monthly cycle: timesheet list, approval drawer, status line per employee per month, send drawer, reminder state, locked-month state (amended, needs approval).
5. A **mark** concept and an app icon concept, plus a lockup with MTB3A ("by MTB3A" or equivalent) for the suite look. Do not invent the store name.

Nothing in the design ships before Basel approves the wireframes (MUT-1693). Copy follows the minimal rule above. Arabic copy goes through `docs/i18n/arabic-copy.md`.
