# MUT-1747 research: MTB3A as the suite core (partner apps, scopes, add-ons, Sign in with MTB3A)

epic-ops planner, 2026-12-12. Builds on ADR-514..517 (merged f83840736) and the Confluence plan page
"Suite plan: MTB3A as the core…" (40370178). Nothing here re-opens those decisions.

## 1. Usage today (data, not opinion)

- **PostHog (project 304889, last 30 days):** no event measures partner-app traffic, sign-in method or add-on use.
  The only partner-flavoured event is `partner_signup_attributed` (5 people), which is the referral programme, not
  this epic. Partner calls are server-to-server, so PostHog will never see most of this epic; success has to be
  measured from server logs/usage rows (see the Shape) plus a few portal events on the new sign-in screens.
- **Live partner integrations:** one real Malafat tenant (Sader, ADR-266), bound with an org API key, delegation on.
  Sondok has no credential yet (MUT-1176 planned, not built). HR does not exist yet (ADR-515, v1 starts now).
- **Sentry:** no partner-auth errors to report (no partner traffic besides Malafat; nothing in the integration routes
  in the last 30 days worth listing).

So: no numbers to defend a choice with. Every design choice below is taken from the code that exists and from how the
large suites solved the same problem.

## 2. The people and the moment

- **The owner of a small business** (Sader's partners; a restaurant owner using Sondok; an employer starting HR). They
  meet this epic three times: when they open a second app (Malafat, Sondok, HR) and are asked to sign in, when they pair
  a till or a kiosk, and when something they bought in one app turns on in another. They don't think in "apps" or
  "integrations"; they think "my business" and "the thing I pay for".
- **The employee** (Sader's lawyers and secretaries; later a kiosk user) signs in to Malafat or the HR screens every
  morning on a phone or office PC. For them the only visible change is the sign-in button and, once, linking their
  existing Malafat account.
- **The accountant office** sees none of this directly; they benefit when HR timesheets and payroll land on their desk.
- **The partner app developer** (us, in Malafat, Sondok, HR repos) is the real "user" of most of this epic: the API
  shape, the scope table, the catalog keys, the webhook and the OIDC endpoints.

What they do today instead: Malafat users have a Malafat account and, separately, an MTB3A account reached through
"Sign in with Malafat" (MAL-1539); add-ons are bought twice (Malafat Stripe + MTB3A Stripe); Sondok pilots would have to
sign the owner in on a shared tablet. The cost: two passwords, two bills, an owner password typed on a shared till.

## 3. Similar products (how they solved the same moment)

Verified items are marked **(checked 2026-12-12)**; the rest is from product knowledge and must be read as patterns,
not current-UI claims.

1. **Xero: Sign in with Xero + tenant connections.** OIDC scopes `openid profile email`; the ID token gives `sub`,
   `xero_userid`; the app then calls `GET /connections` to list the organisations (tenantId, tenantType, tenantName)
   the user authorised, and sends `Xero-Tenant-Id` on every API call. Organisation choice happens on Xero's consent
   screen (the user ticks which orgs the app may reach). Practice (accountant) tenants are a separate tenant type.
   **(checked 2026-12-12: connections fields and userinfo fields via developer samples and Databricks/Clerk guides.)**
   - Steal: identity (`sub`) is separate from the tenant list; the tenant is picked on the identity provider's
     screen; the app gets a list it can show again later.
   - Avoid: Xero's consent screen asks every time for every org; first-party apps should not see a consent screen.
2. **Atlassian (one account, many products, many sites).** One Atlassian account signs in to Jira, Confluence, Bitbucket;
   after sign-in a site picker appears only when the account belongs to more than one site, and remembers the last.
   Products are entitlements on a site ("Jira on acme.atlassian.net"), billed in one place. Consent is never shown for
   Atlassian's own products.
   - Steal: the picker only when there is a real choice; remember the last choice; entitlements are per site
     (= our profile), not per person.
3. **Google (account chooser + Workspace).** "Choose an account" when the browser holds more than one session; first-
   party Google apps never ask consent; Workspace admins switch services on/off per organisation and every app reads it.
   - Steal: chooser shows names people recognise (name + email/avatar), one tap; services are org-level switches.
4. **Zoho One.** One Zoho account across ~45 apps; the admin enables apps per user; SAML/SSO in front of
   accounts.zoho.com; community reports that one email can't belong to two Zoho One orgs (a pain point).
   **(checked 2026-12-12: community threads and Duo/Okta SSO guides only; no official org-picker documentation found.)**
   - Avoid: one email = one org. Our people (accountants, Sader partners with their own businesses) belong to several
     profiles; the profile must be chosen, not assumed.
5. **Shopify app billing.** The platform bills merchants for apps; apps read subscription state from Shopify. Shopify's
   own guidance: treat the `app_subscriptions/update` webhook as a signal and re-query the active subscription; run a
   scheduled reconciliation; never gate access on the webhook payload alone.
   **(checked 2026-12-12: shopify.dev billing docs and community staff answers.)**
   - Steal: "webhook = poke, API = truth" for our entitlement change notifications; a version/ETag so apps can poll
     cheaply.
6. **Intuit (QuickBooks + Intuit account).** One Intuit account across QuickBooks, TurboTax, Mailchimp; "Sign in with
   Intuit" for app-store apps; company picker after sign-in when the user has several companies (realmId).
   - Steal: the company (realm) id travels with the app's tokens, so every API call is bound to one company.
7. **Square (devices).** A Square till is paired with a one-time device code created in the seller's dashboard, never
   with the owner's password on the device; device codes expire; the dashboard lists devices and can deauthorise one.
   - Steal: exactly MUT-1176's plan (code from the owner's side, token on the device, revoke from the dashboard).
8. **Stripe (webhook signing).** `Stripe-Signature: t=<ts>,v1=<hmac>` with a per-endpoint secret shown once,
   5-minute tolerance, retries with back-off for up to three days, events carry an id for de-duplication.
   - Steal: the signature header shape, the secret-per-endpoint, the replay tolerance and the retry ladder.

## 4. Content

- Sign-in buttons people know: «تسجيل الدخول باستخدام Google», "Sign in with Google", "התחברות עם Google".
  Ours follows the shipped Sign in with Malafat strings (`hosted.malafatSignIn.*`: «الدخول عبر Malafat»):
  "Sign in with MTB3A" / «الدخول عبر متابعة» (decided by Basel 2026-12-12) /
  "התחברות עם MTB3A". English is always "MTB3A" (ADR-173).
- Housekeeper glossary (Confluence 40796161); Basel decided these terms 2026-12-12: customers say **Connected app**
  («تطبيق متصل», «אפליקציה מחוברת», already shipped on the Connected apps list), never "partner app" (Partner is a
  firm role). «إضافة» already means Add, so "add-on" needs Malafat's own word (MUT-1748's job; no add-on is visible in
  this epic). "Device" already means a signed-in device and this-device mode, so a till or kiosk is named by what it is
  "a secure way to connect", worded to the context (Basel 2026-12-12); in this epic device credentials stay invisible (MUT-1291 owns the
  screen). Customers never see catalog keys or scopes; "permissions" (الصلاحيات / הרשאות) only.
- Context line on the sign-in page when an app sent you: Atlassian/Google show the app ("to continue to Jira"). Ours:
  «للمتابعة إلى ملفات» / "to continue to Malafat" / "כדי להמשיך ל-Malafat". One line, no explanation.
- Picker title: Atlassian "Choose a site", Intuit "Choose a company". Ours: «اختر العمل» / "Choose a business" /
  "בחירת עסק". Rows show the profile name and the person's role there (owner, bookkeeper), nothing else.
- Device pairing and add-on wording are in MUT-1176/MUT-1291 and MUT-1748, not here.

## 5. Steal / avoid

| Take | From | Where it lands |
|---|---|---|
| Identity (sub) separate from the business (profile) list; app keeps the profile id on its own tokens | Xero, Intuit | MUT-1753 claims + `profile_id` on the token |
| Picker only when more than one connected profile; remember the last | Atlassian, Google | MUT-1753 portal screen |
| No consent screen for our own apps | Google, Atlassian | MUT-1753 `firstParty` clients |
| Webhook is a poke, the read API is the truth; version for cheap polling | Shopify | entitlement change notifications |
| Signed webhooks with a per-endpoint secret, timestamp tolerance, retry ladder | Stripe | entitlement change notifications |
| One-time device code from the owner's side; revocable device token | Square | MUT-1176 (already planned that way) |

| Avoid | Seen in | Why |
|---|---|---|
| One email = one organisation | Zoho One | our people sit in several profiles |
| Consent on every sign-in, ticking orgs each time | Xero | first-party, and only one profile is connected per app |
| Gating access on webhook payloads | Shopify warnings | lost or reordered deliveries |
| Matching accounts by email | (ADR-254 rule) | account takeover; link once, by signed claim |

## Sources

- [Xero Practice Manager OAuth2 sample (connections, tenant types)](https://github.com/XeroAPI/xeropracticemanager-dotnetcore-oauth2-sample)
- [Clerk: Xero social connection (OIDC scopes)](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/xero.md)
- [Databricks: Xero source setup (connections endpoint)](https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/xero-source-setup)
- [Xero product ideas: partner practice OIDC SSO](https://productideas.xero.com/users/6685795467-gavin-wickens)
- [Shopify: App pricing / subscriptions](https://shopify.dev/docs/apps/billing/subscriptions)
- [Shopify community: app_subscriptions/update behaviour](https://community.shopify.dev/t/clarifying-app-subscriptions-update-webhook-behavior-in-the-billing-system/25467)
- [Zoho One SSO tips](https://help.zoho.com/portal/en/community/topic/zoho-one-%e2%80%98tips-and-tricks%e2%80%99-single-sign-on-sso-in-zoho-one?page=5)
- [Zoho: multiple Zoho One accounts thread](https://help.zoho.com/portal/en/community/topic/multiple-zoho-one-accounts?page=1)
- [Duo: SSO for Zoho One](https://duo.com/docs/sso-zoho-one)
