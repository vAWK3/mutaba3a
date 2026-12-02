## Shape (epic-ops planner, 2026-12-03)

**Problem.** Every consent or permission ask is one-off text written per feature. The usage
ask's title «مشاركة بيانات استخدام مجهولة؟» failed two new users: «مجهولة» means nothing to them
and the 3-sentence body is not read on a phone sheet. They answered blind. And the answer lives
only on the device: the phone forgets it at sign-out and asks again; phone and portal ask
separately; a decline sends nothing, so we can't even tell how many say no.

**Who.** Every signed-in person on the phone (iOS/Android) and the portal, on their first
sign-in; accountants at their first client (notifications); later every feature that needs a yes.

**Jobs.**
- When the app asks me for something, I want to see in two seconds what it takes and what it
  never takes, so I can answer knowingly.
- When I already answered, I want it to stay answered on my other devices and after signing in
  again, so I'm not asked again for nothing.
- (Basel) When we change an ask, I want to know whether more people say yes because they
  understand, without counting any one person.

**Success.** Yes rate per consent version (server counts, no person attached): usage v2 vs the
v1 proxy (first-run yeses ÷ new accounts, Nov 2026: 23 production yeses in a month). Secondary:
fewer later Settings opt-outs per opt-in (PostHog `analytics_opted_out` ÷ `analytics_opted_in`).
No PostHog event is added: the consent screen's own view is never counted (rule: nothing before
a yes); the yes rate comes from the server's anonymous counts.

**v1 scope.**
1. A versioned consent catalog (`docs/consent/catalog.json`, mini-crm; byte-identical copy in
   Flutter, the events.json pattern) read by phone, portal and server.
2. Server: answers per person `{consentId, version, choice}`, the re-ask rule, anonymous yes/no
   counts per consent+version+surface, an operator read-out (MUT-1112).
3. Phone engine + usage ask (MUT-1113), phone notifications ask (MUT-1114), portal engine + usage
   ask replacing the banner (MUT-1115).
4. Privacy policy: the answer is kept with the account (MUT-1116, new).
5. Illustrations from Claude Design (MUT-1111).

**Later (same engine).** MUT-1003 check-in and MUT-606 reminders notifications asks (they add
catalog entries, no new UI); receipt AI reading (migrate `receiptAi*` onto the engine when its
offer is next touched; its version scheme already matches); pilot watched sessions; landing
cookies (none today: landing is cookieless).

**Out of scope.** Changing what analytics collects; any new PostHog event; the AI sub-processor
wording (done in MUT-1008/ADR-371, its consent stays where it is for v1).

**Risks.**
- Policy drift: keeping the answer server-side changes the privacy policy's promise ("kept only
  on your phone"); the policy ticket (MUT-1116) must land before or with MUT-1112's deploy.
- Old answers live on devices only: a declined-v1 answer the phone cleared at sign-out can't be
  recovered; those people simply see v2 as a first ask (same outcome).
- Phone sheet with illustration + 8 list items on an iPhone SE at the largest text: must scroll
  inside the sheet with the buttons pinned.
- The portal ask must never block a deep link an accountant opened.

**Open product questions (Basel, one inbox round; recommendations marked).**
- **Q1 One answer per person, everywhere** (recommended A): the usage answer is kept with the
  account, so a yes or no on the phone also answers the portal, and survives sign-out. B: keep
  it per device as today (the re-ask rule then runs per device). *pending Basel*
- **Q2 Phone form**: pick A/B/C from the wireframes. *pending Basel*
- **Q3 Portal form**: pick A/B/C (centered card, drawer, full-page step). *pending Basel*
- **Q4 Copy deck**: titles, ✓/✗ lists, buttons in ar/en/he, signed off once with the picks.
  Recommended buttons name the act on both sides («مشاركة» / «عدم المشاركة»). *pending Basel*

**Technical decisions taken (RULES §3).** Bundled catalog (offline, before any network) over a
fetched one; server is the truth for person-scope answers, devices cache; device-scope asks
(OS permissions) keep their answer on the device and only report an anonymous count; counts
incremented in the same transaction as the answer; legacy v1 device answers uploaded once as
`source: legacy` (not counted); one ADR (ADR-380) for the engine.
