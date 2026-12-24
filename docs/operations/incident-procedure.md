# Security incident procedure (MUT-1154)

The written procedure the SHAAM security appendix §9–11 and commitment letter 7(5) ask the software house (Basel Sader, personally) for, and privacy
regulation 11(c) asks to review every year. It covers MTB3A: the API, the portal, the phone app and the Tax Authority
connection.

- **Owner:** Basel Sader, as the software house.
- **Deputy:** none (Basel, 2026-12-23). Neither SHAAM document asks for one; it was our own addition. Alerts reach the
  owner by mail and SMS. Name one before the owner is away and unreachable for more than a day, or when someone joins.
- **Last reviewed:** 2026-12-04 (first version). **Next review: 2027-12-03.** At each review run the tabletop drill (§8),
  update this file, and write the date here.

## 1. What counts as an incident

Anything that did or could expose, change or lose customer data, sign-in secrets or a Tax Authority token, or let
someone act as a customer. For example:

- A sign-in attack: credential stuffing, a burst of failed sign-ins, a second-step lockout (the password was right).
- An account taken over, or a factor enrolled by someone else.
- A Tax Authority refresh refused (`invalid_grant`): consent withdrawn or the token misused.
- A leaked secret: `SESSION_TOKEN_PEPPER`, `TAX_AUTHORITY_TOKEN_KEY`, `TWO_FACTOR_SEAL_KEY`, the Tax Authority OAuth
  client secret, Stripe, Resend or GCP keys.
- Data reaching the wrong person (a mail, a share link, an export), or data lost.
- A vulnerability found in our code or a dependency that is reachable in production.
- Phishing that uses MTB3A's name.

## 2. Where incidents are detected

| Source | What it catches |
|---|---|
| `security_incidents` (`npm run security:incidents -- --url "$URL" --open`) | Opened automatically (ADR-420): credential stuffing per IP or site-wide, forged Tax Authority callbacks per IP (`tax_authority_callback_forged`), lockouts, second-step lockouts, operator two-step resets, refused Tax Authority refreshes |
| Cloud Monitoring policies "Sign-in attack suspected" and "Tax Authority refused a token refresh" (`monitoring.tf`) | The same, mailed to the operator at once |
| Customers' own alerts (mail and in-app, MUT-1151) | A customer replying "this wasn't me" |
| Sentry (`mutaba3a-web`, `mutaba3a-flutter`) and the uptime policies | Errors and outages that may hide an attack |
| The 12-month `auth-events` log bucket (ADR-274) | Every sign-in, two-step, password and Tax Authority event |
| Cloud Audit Logs (GCP) | IAM, Secret Manager and database access by people |

## 3. Severity

| Severity | Meaning | Respond within |
|---|---|---|
| **High** | Data, a secret or a Tax Authority token exposed or likely exposed; an account taken over; credential stuffing in progress; a refused refresh that may be misuse | At once, any hour |
| **Medium** | An attack that failed but reached a correct password (second-step lockout); a reachable vulnerability with no sign of use | Same working day |
| **Low** | A lockout, an operator reset, a single suspicious sign-in the customer confirmed | Next working day |

The `security_incidents` row's severity is the starting point; raise it if what you find is worse.

## 4. First hour (High)

1. Open a Jira issue in MUT labelled `security-incident` (summary: date, kind, severity). Every action from here goes
   in it, with the time. Link the `security_incidents` row id.
2. **Tell the Tax Authority at once** when the incident touches, or may touch, the Tax Authority connection, issuing, or
   a customer who issues through SHAAM: mail **lakohot-bt@taxes.gov.il** (commitment letter 7(5)). Say what happened,
   when, which customers or software-house details are affected, and what was done. Don't wait for the full picture;
   send updates.
3. Contain (§5).
4. Keep the evidence (§6).

## 5. Contain

| Situation | Action |
|---|---|
| One account taken over | `npm run rotate:password -- --url "$URL" --email <email> --lock` (signs every session out), then `npm run two-factor:reset -- --url "$URL" --email <email>` (the attacker may have enrolled a factor). Send the person the printed link over a known channel. |
| Many accounts attacked | Check `security:incidents`; block the source at the Cloudflare front door if it is a few IPs; consider `rotate --lock` for every account that had a successful sign-in from the attacking source (the auth-events log lists them). |
| A Tax Authority token exposed or misused | Disconnect the profile (`DELETE /v1/issuing/tax-authority`, or ask the owner), then rotate `TAX_AUTHORITY_TOKEN_KEY` (every stored token must then be reconnected). |
| The Tax Authority OAuth client secret exposed | Ask the Tax Authority to rotate it; put the new one in Secret Manager; redeploy. |
| Sessions possibly stolen | Rotate `SESSION_TOKEN_PEPPER` (`terraform apply … -replace=random_password.session_pepper`, then deploy): everyone is signed out and every open setup link dies (server/DEPLOYMENT.md). |
| `TWO_FACTOR_SEAL_KEY` exposed | Rotate it without re-enrolment (MUT-838): put the new key in `TWO_FACTOR_SEAL_KEY` and the old one in `TWO_FACTOR_SEAL_KEY_PREVIOUS`, deploy, run `npm run two-factor:reseal` (it prints counts and any user id whose secret no listed key opens; those people reset with `two-factor-reset`), then drop the old key. Recovery codes made under a dropped key stop matching: those people regenerate theirs. If the key leaked, an attacker with the database could read the secrets sealed under it until the reseal has run. |
| A provider key exposed (Stripe, Resend, GCP) | Revoke it at the provider, put a new one in Secret Manager, redeploy. |
| A reachable vulnerability | Turn the feature off by its flag where there is one; otherwise ship the fix as a hotfix release. |

## 6. Keep the evidence

- Don't delete or change logs. The `auth-events` bucket keeps every authentication event for 365 days; export the
  incident's window to a file in the Jira issue if it may be needed past that.
- Note the `security_incidents` row, request ids, IP digests and times in the Jira issue.
- For data loss or tampering, use Cloud SQL point-in-time recovery into a **new** instance to compare; never restore
  over production without Basel's decision.

## 7. Notify

| Who | When | How |
|---|---|---|
| The Tax Authority | At once, whenever the Tax Authority connection, issuing, or SHAAM customers may be affected | lakohot-bt@taxes.gov.il |
| The Privacy Protection Authority | A severe security incident under the Privacy Protection (Data Security) Regulations 2017, reg. 11 | The authority's severe-incident report; the lawyer confirms whether it applies |
| Affected customers | As soon as we know who they are and what they should do | A direct mail from the owner, in their language; MTB3A's own alerts are not enough for a confirmed incident |
| Third parties involved (Google Cloud, Resend, Sentry, PostHog, Netlify, Stripe) | When their service is the source or holds affected data | Their security contact |

## 8. Close and review

1. Close the `security_incidents` row: `npm run security:incident-close -- --url "$URL" --id <uuid> --note "<what was found and done>"`.
2. In the Jira issue: the timeline, the cause, what was exposed, who was told and when, and the follow-ups (each its own
   ticket). Then close it.
3. Within two weeks of a High incident: a short review (what let it happen, what would have caught it sooner), and
   change this procedure if it was wrong.
4. **Annual review and drill** (privacy regulation 11(c)): once a year, by the date at the top, walk one scenario from
   §1 end to end on the tabletop (who is called, which commands, which mails), check every command here still exists,
   review the access register, and write the date and findings in the review log below.

## Review log

| Date | Who | Drill scenario | Findings |
|---|---|---|---|
| 2026-12-04 | Written (MUT-1154) | — | First version; deputy to be named |
