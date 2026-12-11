# Shape: the You area (MUT-1625 + MUT-1298, epic MUT-1404)

**Problem.** A person's own settings now live in one list behind the avatar on the portal (MUT-1577), and the phone is about to follow (MUT-1625). A profile's settings do not: on the portal they are split across the chip sheet's «This profile» rows, a Manage profiles drawer whose edit form hides Owners below it, and three pages under `/you/` that light the person's island although they belong to the profile. Basel could not find how to add a co-owner to Nal Software. The phone already has one page per profile, reached from a Profiles group on its Account page, which the portal has no twin for. Basel (2026-12-10): Settings and profile settings are the same "You" area; plan them together.

**Who.** Owners of one to three profiles (personal + business), co-owners, and accountants who hold client books. Rare visits, high stakes: setup, a partner joining, an accountant asking for access, the plan, the language.

**Jobs.**
- When a partner joins my business, I want to add them as an owner in two taps, so I stop sharing my password.
- When my accountant asks for access, I want to find that profile's sharing at once, so I can answer while they wait.
- When I change something, I want to know whether it is mine or the business's, so I don't change the wrong one.
- When the language or the plan is wrong, I want it first and obvious (done by MUT-1577).

**Success.** Owners reached in ≤ 2 taps from Settings or the chip (MUT-1298 AC 1); every per-profile row is under a heading naming its profile (AC 2); the same structure on portal and phone. Events: `settings_opened {group, surface}` (exists) extended with `scope: person|profile`; new `profile_settings_opened {section, surface, entry: settings|chip|deeplink}`; the invite itself is already measured by `co_owner_invited` (MUT-1099).

**v1.** One structure for the You area on both surfaces (per Basel's pick): person Settings as built + one page per profile with sections (Details, Business details, Owners, Accountant, Invoicing, Employees, Categories, Firm), its entry from Settings and from the chip; Owners shows current owners and the request route when invites are off, Invite when on; old drawer/URL keys redirect; phone MUT-1625 lands in the same structure.

**Later.** Turning `OWNER_INVITES` on in prod (separate deploy decision, out of scope). Moving the personal "From your accountant" messages out of «This profile» (it is the person's; the audit flagged it) — folded in if the pick places it.

**Out of scope.** New settings; theme control; operator settings; any server change beyond what a section needs (none expected).

**Risks.** Breaking deep links (`?manageProfiles`, `?editProfile`, `/you/sharing|invoicing|employees`, phone `/capture/account/profiles/:id/...`, push payloads); the chip sheet losing the quick "This profile" doors people learned; iPad two-pane on the phone; Model 2 drift (person and profile rows looking alike).

**Open product questions (recommendation, pending Basel's pick):**
1. Where does a profile's settings page hang: under Settings (one You area), under the chip only, or a scope switch inside Settings? → the three wireframe alternatives; recommendation in the pick.
2. Does the chip sheet keep its «This profile» rows? → *Recommended:* no; one row "Profile settings" that opens the profile's page (two doors, one page).
3. Does the phone keep the default-capture radio on the profile cards? → *Recommended:* yes, unchanged (MUT-1349).
