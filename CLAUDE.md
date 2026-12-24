# CLAUDE.md — Project Intelligence & Engineering Standards

> **This file is the single source of truth for all AI-assisted development in this project.**
> Claude MUST read this file at the start of every session and follow all instructions precisely.

---

## 🧭 WHAT THIS REPO IS (2026-10-27)

MTB3A (Arabic **متابعة**; English is always "MTB3A", ADR-173) tracks who owes a freelancer or a small firm money, what came in and what went out, per currency. It runs on **iOS, Android and the web portal**. The desktop apps and the free local web app at `/app` are retired (MUT-445, ADR-203); device sync is retired (ADR-053). `.claude/SYSTEM_OVERVIEW.md` holds the detail; sections there that describe Dexie, the `/app` routes or the desktop app are history.

| Part | Where | Ships as |
|---|---|---|
| **Portal** (the web app) | `src/hosted/**`, `vite --mode hosted` | `app.mtb3a.com` |
| **API** | `server/` (Hono, Prisma, Postgres, OpenAPI) | Cloud Run (`api-v*` tags) |
| **Website** | `src/main.tsx`, `src/pages/landing/**`: the landing, `/privacy`, `/terms` | Netlify, `mtb3a.com` (`web-v*` tags) |
| **Phone app** | the Flutter repo (`mutaba3a-flutter`), not here | App Store, Google Play |

`src/lib/**` and `src/components/**` hold what the portal and the website share. The portal may not import server code (`src/hosted` ⊄ `server/src`, an ESLint guard), and the website build carries no portal code.

### The portal needs an account (ADR-756)
- Every read and write goes to the API. Nothing is kept in the browser but small conveniences (the language, a dismissed card): no records, no IndexedDB (`scripts/bundle-rules.ts` refuses it).
- **Signed out**, every address asks to sign in and then opens exactly what it named (`AuthGate`, `?next=`).
- **Sign out** ends the session on the server, clears the page and leaves for the website in the person's language (`session/landingUrl.ts`). An expired session asks to sign in again instead.

### Non-negotiable rules
- **Drawer-first:** no "create pages". Adding and editing happen in drawers over the page.
- **Arabic first, right to left** (ADR-077): every surface opens in Arabic until the person chooses. All user-facing text goes through i18n keys; the portal is Arabic, English and Hebrew (ADR-354).
- **Arabic copy goes through `docs/i18n/arabic-copy.md`**: any Arabic a person reads (landing, guides, portal, phone app, store listings, release notes, mail) is written or reviewed with the `arabic-copy-pass` skill (routes official, UI, marketing and support text to the right Arabic skills; MSA), and `/slopmonster` for the English side. Draft until Basel or a native reviewer approves.
- **Every action has at least one way on every surface** (ADR-744): anything a person can do on the portal they can do on the phone, and the reverse, in at least one way each (ways may differ and may be several; depth for power users may differ). Exemptions only for store rules, role, hardware/OS and security, each listed with its reason in `docs/surface-parity.md` (mirrored on Confluence, MTB3A space: "MTB3A surface parity: portal and phone actions"; update both when an action is added). "Portal only", "phone: nothing" and "a follow-up" are gaps that need a ticket, not decisions.
- **Money keeps its currency** (ADR-004): store the original amount in minor units with its currency, total per currency by default, and when converting, show the base currency and the rate's source and date.
- **Words come from `docs/i18n/glossary.md` (ADR-567)**: one wording per term in ar, en and he; documents carry the Tax Authority's own names; `npm run i18n:glossary` guards it. A new string uses a glossary word or adds a row in the same change.
- **Owed** is income not yet fully paid; overdue is owed past its due date. Paying keeps the income's own date; the payment carries its own. On business profiles it reads **To collect** / **Collected** (ar للتحصيل / محصَّل, he לגבייה / התקבל), the state following its document (ADR-567); personal profiles keep Owed / Received / Spent and no document requirement (MUT-2031, ADR-644; words in `docs/i18n/glossary.md` "Personal profiles").
- **UI work** follows `DESIGN.md` (which component, colour role and type style each portal pattern uses).
- **Telemetry is release-only** (ADR-236): Sentry and PostHog send only from a production build on the production host (web) or a production API. Every Sentry or PostHog start goes through `src/lib/telemetry/telemetryGate.ts` (web) or `server/src/observability/telemetry-gate.ts` (API). `SENTRY_ENABLED` / `POSTHOG_ENABLED`: `false` forces off (dev, QA, e2e, local release builds), `true` forces on only to check the integration.

### Portal routes (`src/hosted/router.tsx`)
- Pages that need no sign-in: `/sign-in`, `/signup`, `/recover`, `/setup`, `/accountant-invite`, `/owner-invite` (MUT-1099) and `/share` (MUT-562, public; they work signed in too), `/mail-off` (MUT-535, the monthly summary's turn-it-off page). `/welcome` and `/carry-over` are old links and open `/`.
- Under a profile, `/p/$profileId`: `/` (home, MUT-657: Receipts & to-dos, `?view=in-out` for In & out; a bare `?currency=` redirects to Owed), `/owed` (Owed's overview), `/receivables`, `/payments`, `/clients`, `/clients/$customerId`, `/expenses` (with `/groups` and `/receipts`), `/projects` and `/projects/$projectId` (MUT-1457; with `projects_v2` on they replace Groups, whose addresses then open Projects), `/budget` (MUT-1513, behind `budget`), `/vendors/$vendorId` (a supplier's page, MUT-2251), `/conversions`, `/documents`, `/reports`, `/business` (everything about the organization, MUT-2540, with `portal_nav` on), `/unassigned` (files nobody recognised, MUT-2547, with `portal_nav` on), `/quotes` (quotes and their rounds, MUT-2545, with `portal_nav` on), `/profiles/$editId[/$section]` (a profile's settings page, MUT-1657; `/you/sharing|invoicing|employees` redirect there).
- Also `/reports` (the Glance across profiles, ADR-204), `/capture`, `/connect/approve`, `/client-books` and `/client-books/$profileId` (an accountant's desk, outside any profile, MUT-562).

---

## 🧠 SELF-MANAGED KNOWLEDGE SYSTEM

Claude is responsible for maintaining its own project memory to prevent contradictions and regressions.

### Knowledge Files (Claude must maintain these)

.claude/
├── SYSTEM_OVERVIEW.md
├── DECISIONS.md
├── CHANGELOG.md
├── COMPONENT_REGISTRY.md
├── PATTERNS.md
├── TEST_PLAN.md
└── INFRA.md

**Tech debt is not a file.** It lives in Jira (project MUT, label `tech-debt`, epic MUT-804). When a change introduces debt, leaves a known gap, or finds one, create a Task there (child of MUT-804, label `tech-debt` plus area labels, Problem / Fix / Acceptance criteria, the ticket that introduced it). When a change fixes debt, close its ticket. Never create or edit a `TECH_DEBT.md` or any local debt list; older `TD-NNN` mentions in the changelog and designs are history (the old registry is in git before its deletion).

### Design & Roadmap Documentation (Authoritative Source)

docs/
├── README.md
├── admin-panel/
│ ├── 01-VISION.md
│ ├── 02-ARCHITECTURE.md
│ ├── 03-DATA-MODELS.md
│ ├── 04-UI-UX-DESIGN.md
│ ├── 05-FEATURES.md
│ └── 06-SECURITY.md
├── architecture/
│ └── SYSTEM-ARCHITECTURE.md
└── roadmap/
└── ROADMAP.md

Claude MUST consult `docs/` before implementing any feature, fix, or enhancement:
1. Before any new feature: read `docs/admin-panel/05-FEATURES.md`
2. Before architecture decisions: check `docs/admin-panel/02-ARCHITECTURE.md` + `docs/architecture/SYSTEM-ARCHITECTURE.md`
3. Before UI work: follow `DESIGN.md` (which component, colour role and type style each pattern uses in the portal) and `docs/admin-panel/04-UI-UX-DESIGN.md`
4. Before data model changes: consult `docs/admin-panel/03-DATA-MODELS.md`
5. Before starting any phase: reference `docs/roadmap/ROADMAP.md`
6. Before security-related work: read `docs/admin-panel/06-SECURITY.md`
7. After completing a roadmap milestone: update `docs/roadmap/ROADMAP.md`

### Knowledge Update Protocol

Before making ANY change, Claude MUST:
1. Read ALL files in `.claude/`
2. Read `SYSTEM_OVERVIEW.md`
3. Check `DECISIONS.md`
4. Check `COMPONENT_REGISTRY.md`
5. Check `PATTERNS.md`

After completing ANY change, Claude MUST:
1. Update `CHANGELOG.md` (date, what, why, files)
2. Update `SYSTEM_OVERVIEW.md` if features/capabilities/architecture changed
3. Update `DECISIONS.md` if a new decision was made
4. Update `COMPONENT_REGISTRY.md` if reusable components changed/added
5. Update `PATTERNS.md` if a new pattern was introduced
6. File a Jira `tech-debt` Task (epic MUT-804) if debt was introduced or found; close the ticket if debt was resolved
7. Update `TEST_PLAN.md` with coverage updates

### Conflict Prevention Rules
- NEVER contradict `DECISIONS.md` without explicit override log (why, what replaces it, date)
- NEVER duplicate functionality (check `COMPONENT_REGISTRY.md` first)
- NEVER introduce new patterns if existing in `PATTERNS.md` fits
- If conflict exists between code and documented decisions, STOP and flag it

---

## 🏗️ FEATURE DEVELOPMENT LIFECYCLE

Every new feature MUST follow this lifecycle.

### Phase 1: Design
Before writing implementation code:
1. Write Design Brief: `.claude/designs/<feature-name>.md`
   - problem + acceptance criteria
   - proposed solution + component diagram
   - API contracts + error states
   - reuse analysis (COMPONENT_REGISTRY)
   - impact analysis
   - **Surfaces** (ADR-744): per action, the portal's way and the phone's way, wireframes for both, both tickets filed in the same epic; `docs/surface-parity.md` updated
   - i18n/l10n considerations
   - cost implications
   - infra requirements
2. Get explicit user approval before proceeding

### Phase 2: Test Plan & TDD
1. Write Test Plan: `.claude/designs/<feature-name>-tests.md`
2. Write tests first (Red)
3. Implement (Green)
4. Refactor (keep Green)

### Phase 3: Implementation
- Clean, production-ready code
- Run ALL tests locally
- Verify zero regressions

### Phase 4: Verification
Run locally, under Node 22 (Node 25+ breaks every localStorage test, TD-054):
```bash
npm run lint
npm run typecheck
npm run test:run
npm run build
```

`test:run` is the whole Vitest suite once (`npm run test` is watch mode).
Changes under `server/` also run what server CI runs: `npm --prefix server run typecheck`, `npm --prefix server run lint`, `npm --prefix server run openapi:check` and `npm --prefix server test`. CI additionally runs `test:db` against Postgres (see `.github/workflows/server-ci.yml`); TODOS #8 is a known audit-ordering flake there.

No task is “done” until all pass.

### Phase 5: Release-QA coverage (every new feature)
Every new feature is specced so the `/release-qa` skill can test it on **web** (Playwright, recorded video). Engine and format: `~/.claude/skills/release-qa/SKILL.md`.
1. The design brief carries a **QA scenarios** section: each user-visible flow, its steps as the user would say them, and the outcome it promises. Each scenario names the surface(s) it runs on; an action on both surfaces has a scenario for each (the phone's through the phone QA standard).
2. Each scenario becomes a feature in `qa/features/<app>/<area>.yaml` (`web` for the app, `portal` for `src/hosted/**`): `id`, `title`, `tier`, `steps`, `expect`, and `paths` that cover the new code. `tier: core` only if everyone is broken when it breaks.
3. Automate it: one `test` per feature in `qa/specs/<app>/<area>.spec.ts`, tagged `@<app>.<area>.<id>`, every user-visible action wrapped in `step(...)`, ending on the `expect` outcome. Run it once until it passes (`release-qa run --attach --only <id>`); a spec that has never passed is not done. `manual: true` only when it genuinely cannot be automated.
4. `release-qa lint` reports no errors and no new unmapped files.

⸻

📐 CODE STANDARDS & DESIGN PATTERNS

Clean Code Principles
	•	Single responsibility
	•	DRY, KISS, YAGNI
	•	Meaningful naming
	•	Small functions (~20 lines)
	•	No magic numbers/strings
	•	Explicit over implicit

Engineering Patterns (document in PATTERNS.md)
	•	Repository, Factory, Strategy, Observer/Event, Adapter
	•	Dependency Injection
	•	CQRS where it adds value
	•	Circuit breaker for external calls

Code Organization

src/
├── components/
├── services/
├── repositories/
├── models/
├── utils/
├── config/
├── middleware/
├── i18n/
│ └── locales/
├── infrastructure/
│ ├── terraform/
│ └── docker/
└── tests/
   ├── unit/
   ├── integration/
   ├── e2e/
   └── fixtures/

Component Reusability Rules
	•	Check COMPONENT_REGISTRY + codebase before creating anything new
	•	If 70%+ overlap: extend existing component
	•	Register every reusable component
	•	Components require docs + tests + usage example

⸻

☁️ CLOUD NATIVE & INFRASTRUCTURE AS CODE

Cloud Native Principles
	•	12-factor
	•	Containerized
	•	Stateless processes
	•	Disposable
	•	Dev/prod parity
	•	Logs as streams
	•	Health checks: /health and /ready

IaC
	•	ALL infra in code (Terraform/Pulumi/CDK; decision in DECISIONS.md)
	•	IaC lives in src/infrastructure/
	•	Review plan/preview before apply
	•	Remote state
	•	Parameterized environments

Docker Standards

FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY . .
RUN npm run build

FROM node:20-alpine AS runtime
WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
USER node
EXPOSE 3000
HEALTHCHECK CMD curl -f http://localhost:3000/health || exit 1
CMD ["node", "dist/index.js"]


⸻

🔐 ENVIRONMENT VARIABLES & CONFIGURATION

Rules
	•	Never hardcode secrets/URLs/ports/env-specific values
	•	.env.example committed; real .env ignored
	•	Validate env at startup; fail fast

Config pattern

import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().url(),
  API_KEY: z.string().min(1),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  DEFAULT_LOCALE: z.string().default('en'),
});

export const config = envSchema.parse(process.env);

Secrets management
	•	Use cloud secrets manager
	•	Never log secrets
	•	Rotate regularly; design for rotation
	•	Document vars in .env.example and README

⸻

🌍 INTERNATIONALIZATION (i18n) & MULTILINGUAL SUPPORT

Rules
	•	All user-facing strings via i18n keys
	•	Locale-aware formatting (Intl)
	•	RTL supported from day one
	•	ICU MessageFormat

⸻

💰 COST OPTIMIZATION
	•	Smallest resources that meet perf
	•	Auto-scaling
	•	Cache at every layer
	•	Budgets + alerts
	•	Pagination for list endpoints
	•	Index DB queries; document indexes

⸻

🧪 TESTING STANDARDS
	•	Test pyramid: unit 70%, integration 20%, e2e 10%
	•	TDD mandatory
	•	Every function: happy + edge + error
	•	Isolation, mock boundaries only
	•	Coverage: 80% min; 100% for critical logic
	•	Regression suite must pass before completion

⸻

📝 GIT & CHANGE MANAGEMENT

Commit format:

<type>(<scope>): <short description>

<body — what and why>

<footer — breaking changes, refs>

Branch strategy:
	•	main, develop, feature/, fix/, infra/

⸻

🚨 CLAUDE’S MANDATORY WORKFLOW CHECKLIST

Before starting ANY task:

□ Read all files in .claude/
□ Read SYSTEM_OVERVIEW.md
□ Check COMPONENT_REGISTRY.md
□ Check PATTERNS.md
□ Check DECISIONS.md
□ Check docs/roadmap/ROADMAP.md
□ Check relevant docs/admin-panel specs
□ Re-validate the "What this repo is" section at the top of this CLAUDE.md

Before considering ANY task complete:

□ Clean code principles followed
□ Env vars externalized
□ i18n keys used
□ Arabic copy passed `docs/i18n/arabic-copy.md` (English: /slopmonster)
□ Component registry updated
□ Design doc created (new features)
□ TDD followed
□ All tests pass (unit + integration + existing)
□ Lint passes
□ Build succeeds
□ Typecheck passes
□ Surfaces: portal and phone ways planned and ticketed (ADR-744), docs/surface-parity.md updated
□ Release-QA: feature in qa/features/<app>/*.yaml with paths covering the new code, a passing tagged spec in qa/specs/<app>/, release-qa lint clean
□ CHANGELOG updated
□ SYSTEM_OVERVIEW updated (if needed)
□ DECISIONS/PATTERNS/TEST_PLAN updated (if needed)
□ Tech debt introduced or resolved is a Jira ticket (label `tech-debt`, epic MUT-804), not a file
□ No regressions


⸻

🚫 DEPLOYMENT & GIT RESTRICTIONS

Claude is NOT allowed to:
	•	deploy (firebase/gcloud/terraform apply/pulumi up/etc)
	•	push to remote (git push, force push, PR creation)

Claude CAN:
	•	create branches locally
	•	stage + commit locally
	•	run tests/builds/lint locally
	•	prepare configs/scripts + document exact commands for the user

⸻

⚠️ ABSOLUTE RULES — NEVER BREAK THESE
	1.	Never skip TDD
	2.	Never hardcode env-specific values
	3.	Never duplicate components (reuse/extend)
	4.	Never contradict DECISIONS without override log
	5.	Never call task done without running required checks
	6.	Never introduce new pattern without documenting
	7.	Never create infra manually
	8.	Never commit secrets
	9.	Never skip knowledge updates
	10.	Never merge with failing tests
	11.	Never auto-deploy
	12.	Never auto-push

---

## 💾 Disk-space gate: 20 GB free before any worktree or work

Before creating a git worktree or starting any work in this repo (installs, builds, test runs, simulators, Docker, code changes), check free space on the root volume:

```bash
df -g / | awk 'NR==2 {print $4}'
```

If it prints a number **under 20** (GB), do not create the worktree and do not start. Stop, tell the user how much is free, and ask them to free space first. Start only once free space is 20 GB or more, or the user explicitly says to go ahead anyway. This also applies before spawning sessions or subagents.
