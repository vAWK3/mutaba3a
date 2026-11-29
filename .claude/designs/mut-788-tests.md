# MUT-788 · Test plan: signup choice and its two paths

Design: `.claude/designs/mut-788/claude-design-brief.md` and the two wireframes (the flow is the spec). Account flag: `.claude/designs/mut-787-account-roles.md`.
Test files: `src/hosted/pages/auth/__tests__/SignupPath.test.tsx` (new; `/setup` signup flow and both paths),
`src/hosted/components/__tests__/GetStartedCard.test.tsx` (new; Home card), `src/hosted/pages/views/__tests__/AddClientDrawer.test.tsx` (new),
`src/hosted/pages/auth/__tests__/SetupPage.test.tsx` (updated: the signup block loses name, currency and time zone from the password step),
`server/src/__tests__/account-roles.test.ts` (server: the `business` flag on the SIGNUP redeem; written by the server half).

## Flow under test (SIGNUP link only)

1. **Choice** (screen 1): "What will you track?" with two tiles, "For a business" and "For my own expenses". Required: no default, no skip. Choosing a tile records it and moves on after the tile's selected motion.
2. **Password** (screen 2): "Finish creating your account", the read-only account address, "New password", the terms tick, "Create account". No name, currency or time zone.
3. **Passkey** (screen 3, unchanged MUT-619 step) when `passkeyOfferable`; otherwise straight on.
4. **Business path** (screen 4): "Your business" with business name (required), currency (ILS default), country, "Continue". Creates the business profile, lands on its Home with the Get started card.
5. **Private path** (screens 6–8): "Photograph a receipt", "The amount and date are read for you", "Every receipt lands in your month" with "12 scans a month" and the button "صوّر إيصالًا" to capture (`/capture`).

## Cases

### A. The choice (before the password)
- A1 A SIGNUP link shows the choice first: heading "What will you track?", two tiles, no password field, no default tile selected.
- A2 A SETUP or RESET link never shows the choice (its password step is unchanged).
- A3 The choice is required: no path leads to the password step without a tile.
- A4 Choosing "For a business" shows "Finish creating your account" with the password field.
- A5 The redeem request for a business choice carries `business: true`, `defaultCurrency: 'ILS'` and the browser's `timezone`; no `displayName` is sent.
- A6 Choosing "For my own expenses" sends `business: false`.
- A7 The password step has no name, currency or time-zone fields.

### B. Passkey and the business path
- B1 With a passkey offerable, the passkey step follows sign-in; the path starts after its Not now.
- B2 Without one, the business path starts straight after sign-in.
- B3 "Your business": Continue with an empty name shows the name error and creates nothing.
- B4 Continue with the name and address calls `createProfile` with `{ name, type: 'BUSINESS', defaultCurrency: 'ILS', timezone, address }`, then navigates to `/p/<id>`.
- B5 Currency defaults to ILS; the currency list is the hosted list.
- B6 The country field lists the billing country options, default empty until chosen; the postal code is optional.

### C. The private path
- C1 After sign-in (and passkey), scan 1 "Photograph a receipt" shows with its scene and "Next".
- C2 Next goes to scan 2 "The amount and date are read for you"; Next goes to scan 3.
- C3 Scan 3 shows "12 scans a month" and the button "صوّر إيصالًا"; the button navigates to `/capture`.
- C4 Arabic uses the right-to-left scene variants for scans 2 and 3 (`SignupScan2RtlScene`, `SignupScan3RtlScene`); English uses the neutral ones.
- C5 Every scan screen shows three step dots; the active one is the current screen.

### D. Get started (MUT-676's card, MUT-675's steps)
- D1 A business account (`businessAt`, or an owned business profile) gets the `client` and `expense` steps, first in the list.
- D2 Each is done while one of its own business profiles has a client (or an expense); a private account never gets them.
- D3 "Add a client" opens `/p/<business>/clients?newClient=true`; "Record an expense" opens `/p/<business>/expenses?newExpense=true`.
- D4 With no business of their own, the two rows are inert.
- D5 The card's own rules are MUT-676's (stays until every step is done or hidden; hidden on the server for every device).

### E. Add a client drawer
- E1 `?newClient=1` on the clients page opens "Add a client" with a name field.
- E2 An empty name shows the error and sends nothing.
- E3 Add with a name calls `createCustomer` for the profile, then closes the drawer.

### F. Motion and reduced motion (CSS, checked by the QA flow and review)
- F1 Screen change: 240 ms `--ease-spring`, translate ∓14 px by direction; reduced motion: no movement.
- F2 Tile press scale 0.98; reduced motion keeps the colour change only.
- F3 Scene parts animate once and hold; reduced motion shows the final frame.

### G. Copy
- G1 Every new key exists in `en.json` and `ar.json` (parity test already in `i18n/__tests__/parity.test.ts`).
- G2 No Hebrew in the portal copy (ar and en only).

## QA
- `qa/features/portal-selfservice/signup.yaml` feature `create` updated (no name, currency or time zone on /setup; the choice; the business or private landing).
- New feature file `qa/features/portal/signup-path.yaml` with ids `signup-business-path`, `signup-private-path`, `home-get-started`.
- Specs in `qa/specs/portal/signup-path.spec.ts`, tagged `@portal.signup-path.<id>`, run once with `release-qa run --attach --only <id>`.

## Changes after Basel's follow-up (2026-11-29)
- The business screen takes the full address (line, city, optional postal code, country), stored on the organization.
- Get started folds into MUT-676's card as two steps (no second card); completion is fact-derived on the server.
