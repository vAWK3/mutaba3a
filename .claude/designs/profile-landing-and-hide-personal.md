# Profile landing, default profile and Hide Personal

> **Status:** Proposed. Basel answered the open questions and approved the copy (2026-12-17). Wireframes D and E (default profile, picker order) and the choice of A for the hide control still await a yes. No code before approval.
> **Wireframes:** `profile-landing-wireframes/index.html` (desktop portal and Flutter phone, en/ar).
> **Tickets:** none yet; one epic after approval (server and portal in MUT, phone in the Flutter repo).

## Problem

A user logged expenses meaning the business and landed on Personal twice. Causes, from the code (not confirmed with that user):

- **Phone capture** (`lib/domain/services/default_capture_profile.dart`, `resolveCaptureTarget`): last entry's profile on this device, else the device default (Account › Ways to record › "Logging starts in"), else **Personal**. The last entry comes from the phone's local database; the default is per device, per account, cleared on sign-out. So a new phone, a fresh install, or a last entry on Personal opens capture on Personal. Pickers pin Personal first (`profilesPersonalFirst`).
- **Portal** (`HomeRedirect`, `server/src/routes/me.ts:309`): `/` opens `profiles[0]`: firm profiles, then profiles the person created, Personal last. Nothing is remembered, and the portal has no default setting. First sign-in after signup or the Malafat return goes to Personal.
- **Receipts by email** (`server/src/receipt-email/account-sender.ts`): the account-address sender is made on the person's personal profile, so receipts mailed in file there.

Separately, a person who only runs a business cannot take Personal out of sight. It cannot be deleted or retyped (409 `DEFAULT_PERSONAL_PROFILE`), and trial and plan live on it.

## Decisions (Basel, 2026-12-17)

1. **Hidden Personal is omitted from everything**, every list, pick, total and count. Wherever a figure spans profiles, it filters on "profile not hidden".
2. A conversion or anything that needs a profile uses the **first owned business** when Personal is hidden.
3. Pickers put the **last-used profile first**, not Personal.
4. **No device default.** One default profile per person, stored on the server, the same on every device and on the portal.
5. Copy approved (table below).
6. Assumed, not yet confirmed: option **A** for the hide control (Basel's answers did not pick one).

## Proposed solution

### 1. Default profile (D)

`user.defaultProfileId` on `/v1/me` (nullable), set by `PATCH /v1/me` (shape settled in the plan). Chosen in **Settings › Ways to record › Logging starts in**, a radio list of the person's visible profiles, on the portal (new) and the phone (replaces the device store; `DefaultCaptureProfileStore` goes). The phone's existing strings are reused. Accepting a firm or owner invite keeps setting it, as the phone does today.

Resolution, everywhere a profile must be picked for the person:

1. the default, while it is in `/v1/me` and visible;
2. the profile used last (phone: the last entry's profile; portal: the last opened, per browser);
3. the first owned business;
4. Personal;
5. Unsorted (phone only).

Mid-session the phone draft keeps its target. **This overrides MUT-68's "last-used target on cold launch" AC** (and MUT-121's order): the default now beats last-used, because the setting reads "Logging starts in". Log the override in DECISIONS when built.

Applies to: portal `/`, `/capture`, `/start/*`, restore landing; phone cold-launch capture, `recordingProfileIdProvider`, widget, Siri, voice onboarding (`effectiveDefaultProfileId` callers); the email-receipt intake (below). Existing device defaults are not migrated (the phone one is cleared on sign-out anyway); until a person sets one, rule 2 to 4 apply.

### 2. Hide Personal

`user.personalHidden` on `/v1/me`, written by `PATCH /v1/me`. The profile, its records and its billing stay; only where it shows changes.

- Left out of the portal chip sheet and every phone picker (target picker, move-receipt sheet, group form, ways list, profile chip), the Logging-starts-in list, and **every aggregate** (below).
- Never a landing or fallback target while another profile exists. Hiding clears a default that points at it.
- Shows again from **Show Personal**, the last row of the chip sheet (portal) or the pickers' sheet (phone).
- Only when the person owns at least one other profile; the control is absent otherwise.
- A link straight to `/p/<personalId>` still opens it.

**Control, option A (assumed): a switch on Personal's settings page.** B (a Hide action on Personal's row in the sheet) and C (ask once after the first business is saved) are in the wireframes; C only later, if PostHog shows A is used.

### 3. Picker order (E)

Phone pickers list the last used first, then server order; Personal drops out when hidden. Portal chip sheet order unchanged (current profile marked).

## "Not hidden" audit (decision 1)

One shared predicate, `isVisibleProfile(me, profile)`, on both sides; no surface filters by hand. Known sites to check, each a ticket line with a test:

- `GET /v1/me` profile list, `limits` display counts (plan and cap maths still count Personal: billing is untouched);
- Reports' cross-profile Glance (`GlancePage`, `server/src/summaries/profile-figures.ts`, `verdict.ts`), Home sources, phone recent feed;
- monthly summary mail (`billing/monthly-summary*.ts`) and `email/templates/copy.ts`;
- unread and conversation badges (`unreadByProfile`, `ConversationsRedirect`), daily check-in, reminders and missing-receipt counts (`prompts/feature-facts.ts` `featureCountsOf`);
- accountant desk figures and requests that list the person's own profiles;
- phone widget (`widget_bridge.dart` currency), conversions (`conversionTargetProfileId`), voice onboarding;
- email-receipt intake: files to the default profile, else the first business, not Personal, when Personal is hidden or a default is set (decide in the plan whether the sender row or the intake resolves it).

Stays unfiltered: billing and trial (live on Personal), close account and data export, audit rows, operator tools.

## Copy (approved 2026-12-17)

| Key | en | ar | he |
|---|---|---|---|
| Hide row | Hide Personal | إخفاء شخصي | הסתר אישי |
| Show row | Show Personal | إظهار شخصي | הצג אישי |
| Toast | Personal hidden | تم إخفاء شخصي | אישי הוסתר |
| Undo | Undo | تراجع | ביטול |
| Offer (C, only if built) | Hide Personal? / Hide / Keep | إخفاء شخصي؟ / إخفاء / إبقاء | להסתיר אישי? / הסתר / השאר |
| Default heading | Logging starts in | التسجيل يبدأ في | הרישום מתחיל ב |
| Group | Ways to record | طرق التسجيل | דרכי רישום |

The last two rows are the phone's existing strings, reused on the portal. Add glossary rows for hide and show in the same change (ADR-567).

## Reuse analysis

Chip sheet (`ProfileSheet.tsx`), `RowGroup`/`RowButton`, the Settings › Ways page, the profile settings page, toast with Undo. Phone: `account_ways_screen.dart` (radio list, now server-backed), `profile_chip.dart`, `target_picker_sheet.dart`. New: the two fields, `isVisibleProfile`, one resolver shared by the landing sites.

## Impact analysis

- DB: two nullable columns on the user (default false / null); migration restarts the dev server (warn the orchestrator before merging).
- API: `/v1/me` and `PATCH /v1/me` change; `openapi:check`; contract version bump for the phone.
- Local (signed-out) portal has no business to prefer and no hide; it ignores both fields.
- Analytics: events for hide, show, default chosen (`docs/analytics/events.json`).
- Decisions to log: override of MUT-68/121 cold-launch order; removal of the device default.

## QA scenarios

1. **Default beats history.** Set the default to the business, log an entry on Personal, relaunch; capture opens on the business. (phone)
2. **Default on the portal.** Set Logging starts in to the second business; `/` opens it on a new browser.
3. **No default, fresh install.** Capture opens on the first business, not Personal. (phone)
4. **Hide Personal.** With one business, hide Personal; sheet, pickers and Logging-starts-in omit it; Show Personal brings it back with records intact.
5. **Hidden means omitted.** With Personal hidden and entries on it, Reports and the monthly summary exclude it.
6. **No business, no hide.** Only Personal: no Hide control.
7. **Hiding clears a default on Personal.**
8. **Picker order.** The last-used profile is first. (phone)
9. **Emailed receipt** files on the default or first business when Personal is hidden.

## Test plan

TDD: unit tests for the resolver on both surfaces (default, last used, first business, Personal, missing or hidden profile), `isVisibleProfile` at each audit site, the flag refusal without another profile, `me.ts` output; integration for the chip sheet and ways list; QA specs above (`qa/features/portal/*.yaml`, phone catalog). Server changes run `openapi:check`.

## Cost and infra

Two columns on the user; no new infrastructure.

## Open

- Confirm A for the control, and the default-beats-last-used override.
