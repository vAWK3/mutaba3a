# MTB3A (متابعة)

MTB3A tracks who owes a freelancer or a small firm money, what came in and what went out, per currency. It runs on
iOS, Android and the web portal at `app.mtb3a.com`.

This repository holds:

| Part | Where | Ships as |
|---|---|---|
| Portal (the web app) | `src/hosted/**` | `app.mtb3a.com` |
| API | `server/` (Hono, Prisma, Postgres, OpenAPI) | Cloud Run |
| Website | `src/main.tsx`, `src/pages/landing/**` | `mtb3a.com` |

The phone app lives in its own repository (`mutaba3a-flutter`).

Signed in, the portal reads and writes through the API. Signed out, the same portal runs the API's own routes in the
browser over IndexedDB (`src/hosted/local/`); records leave the device only as a file (Your data › Download and
Restore).

## Money rules

- Every amount keeps its currency, stored in minor units.
- Totals are per currency by default. A converted view shows the base currency and the rate's source and date.

---

## Getting started

```bash
# 1) Clone
git clone https://github.com/vAWK3/mutaba3a
cd mutaba3a

# 2) Install
npm install

# 3) Start dev
npm run dev

# 4) Build
npm run build
```

### Telemetry is release-only (ADR-236)

Sentry and PostHog send only from a production build served on the production host `config/hosts.json` names (the
apex for the website, `app.<apex>` for the portal), and the API reports only when `NODE_ENV=production`. The dev
server, deploy previews, the legacy Netlify and Cloud Run hosts, localhost previews, tests and release-QA send nothing.

| Variable | Unset | `false` | `true` |
|---|---|---|---|
| `SENTRY_ENABLED` | the rule above | off, even in production | on anywhere, only to check the integration |
| `POSTHOG_ENABLED` | the rule above | off, even in production | on anywhere, only to check the integration |

`npm run dev*` and the release-QA config set both to `false`; production deploys leave them unset. A missing key or
DSN is always off. Every event carries its `environment` (`production` or `development`). See `.env.example`.

---

## License & trademarks

Mutaba3a is **source-available** and free to use for **personal** and **educational** purposes.

### Allowed

- Personal use (individual freelancers managing their own work)
- Educational use (learning, teaching, workshops, research, classroom projects)
- Non-commercial community use (as long as no fees are charged for access or use)

### Not allowed (commercial use / reselling prohibited)

- Selling, sublicensing, or reselling Mutaba3a (or forks/derivatives) in any form
- Offering Mutaba3a (or forks/derivatives) as a paid product or service (SaaS), including paid hosting
- Charging fees for access, features, “premium versions,” or bundled distributions that include Mutaba3a
- Using Mutaba3a’s code in a commercial product where the product is sold, licensed, or monetized

If you need commercial use rights (including company use, paid distribution, or hosting), you must obtain explicit written permission from the maintainer.

### Trademarks

The name **Mutaba3a** (متابعة) and the **Mutaba3a logo** are trademarks of the project maintainer.

- You may not use the Mutaba3a name or logo to brand, market, or distribute a fork/derivative.
- Forks must use a different name and branding and must not imply endorsement or affiliation.

### License file

This repository includes a license file that reflects the terms above. See `LICENSE`.

⸻

## Support the project

If MTB3A helps your work, support keeps it alive:
<!-- • GitHub Sponsors: <LINK> -->
<!-- • Open Collective: <LINK> -->
<!-- • Ko-fi:  -->
<!-- • Stripe monthly/yearly support: <LINK> -->

⸻

## Contact & security

    •	Issues / feature requests: GitHub Issues
    •	Security reports: info@mtb3a.com
    •	Maintainer: Barmajiyat Ltd
