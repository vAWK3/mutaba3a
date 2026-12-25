# ADR draft (number at merge): Linking a Barmajiyat account passes the second step, tokens are fresh, and a partner names an owner only with the person's token

**Status:** Draft, 2026-12-25 (MUT-1753, MUT-2554). Items 6 and 7 wait for Basel. Amends ADR-541 d2, ADR-719 and ADR-547 d3; builds on ADR-711 d5, ADR-720, ADR-421.

**Context.** Sign in with Barmajiyat is live (ADR-719). A link was written before the account's second step, nothing told the person, and a reset left it. Partner apps make businesses with no owner, so the Team service never hears of them.

**Decision.**
1. A link is written only after everything the account asks for has passed, its second step included, in the same step that makes the session. Applies to every way of linking.
2. Barmajiyat's sign-in is at most 10 minutes old for a session or a new account, 30 for a link. A key set that can't be read is 503, never 401.
3. A new account from Barmajiyat follows the same switch, address screen and review as any sign-up.
4. The person is told when a Barmajiyat account is connected. A reset by mail ends a link made with the password.
5. An operator's account is linked by the operator script only.
6. `POST /partner/v1/{provider}/profiles` takes the person's Identity token beside the service token. The owner is that token's subject. If they aren't linked, the business waits for them by uid and is registered in the Team service at once. No address is used and no account is made for them.
7. A business added this way never closes the owner's other businesses: those that were open are kept as the choice.
8. Only the operator gives an owner to a business that already exists.

**Alternatives rejected.** *The app sends an owner id or address:* one leaked service token could give or take businesses. *Make an MTB3A account for every new owner:* accounts for people who never came, without terms, and impossible when the address already has one. *Use MTB3A's session token instead of Identity's:* the app would hold a key to the books.

**Consequences.** One additive table for owners who are waiting. Barmajiyat's own second step doesn't count here until MUT-2063. All apps share one token audience; first-party only, accepted.
