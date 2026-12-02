# MUT-146 research: seeing every production error

Planner: epic-ops, 2026-12-02. No UI in this epic, so the research is about the one person who
reads these reports (Basel, on his phone, from a Sentry alert) and how well-run teams keep error
reporting readable and quiet. No competitor UX to compare.

## The person's moment
A new-issue alert reaches Basel's phone. He has seconds to decide: real user broken, or noise?
He needs: which surface, which release, how many people, and a stack that points at our code.
Today (data below) he gets App Review noise titled with the wrong class, one unreadable
"Script error.", and no word at all from Android.

## What production looks like (Sentry 90 days, PostHog 30 days, read 2026-12-02)
| Surface | Sentry project | Events (90d) | Notes |
|---|---|---|---|
| API | mutaba3a-api | 1 (2026-11-07) | `/health` errorReporting: on. The one event is a deliberately-off 503 (MUT-830). |
| Portal | mutaba3a-web | 1 | `Script error.`, no frames, user geo Holon (MUT-1022, MUT-1023). 20 portal users / 30d in PostHog. |
| Landing | mutaba3a-landing | 2 | Stale chunk, fixed (MUT-622). |
| iOS app | mutaba3a-flutter | 28 | Mostly App Review passkey failures; exception type mis-deobfuscated as `DocumentScanner` / `DefaultCaptureProfileStore`; stack = SDK frames only (MUT-1021). Geo Cupertino. |
| Android app | mutaba3a-flutter | **0** | 5 Android users / 30d in PostHog. Never proven (MUT-1024). |

Alert rules exist per project (new issue, regression, spike), production only.

## Practice worth copying (patterns, from Sentry's own guidance and common setups)
1. **Ignore "Script error."** and limit browser reports to your own origin (`allowUrls`): the
   standard answer to cross-origin noise. → MUT-1022.
2. **Don't report expected states as crashes** (feature off, offline, user cancel): keep them in
   logs. The contract already does it for offline/abort; extend to configuration states. → MUT-830, MUT-863.
3. **Give handled reports a stable type and fingerprint** so grouping survives obfuscation and
   refactors. → MUT-1021.
4. **Prove symbolication per platform once**, with a deliberate test crash on a non-production
   environment, rather than waiting for a real crash. → MUT-1024.
5. **Guard privacy settings continuously**, not by hand. → MUT-935.

## Traps
- Turning obfuscation off to fix names (release-gate CR-6 requires it).
- Waiting for "the first real error" as the check: on Android, 5 users may never produce one.
- Fixing location in the SDK only: Sentry derives geo server-side from the connection.
- Tagging a test build `production`: it pages the alerts and skews release health.
