// @vitest-environment node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

/**
 * MUT-1224 (epic MUT-1222, ADR-441): `server/src/moments/catalog.json` is the one moments catalog. The portal imports it
 * and the phone keeps a byte-identical copy (`assets/moments/catalog.json` in mutaba3a-flutter, MUT-1225) pinned by the
 * same sha256 as below; the shared budget vectors travel the same way. How to change either: `docs/moments/README.md`.
 */
const CATALOG_PATH = 'server/src/moments/catalog.json';
const CASES_PATH = 'server/src/moments/__tests__/fixtures/budget-cases.json';

/** sha256 of catalog.json per catalog `version`. Append-only: a change bumps the version and adds a row. */
const PINNED_VERSIONS: Record<string, string> = {
  // MUT-1224: 28 moments, classes required > consent > service > accountant > celebration > discovery > commercial.
  '1.0.0': '24b70716477c50c1b95ef9c4d83ffd3314c2ac168dc6b5158a8cb4ce060f799f',
  // MUT-1247: 29 moments, + push.accountant_message (the accountant message's push, source detector accountant_message_push).
  '1.1.0': 'ddaa9cc9d085cb29bbb019d18e6768651f4e4b5aa61c8c77ccfe6fb8d2774463',
  // MUT-1229: the feature ladder: a `ladder` (after, usedWhen) on tip.scan, tip.bank_texts and tip.portal. The phone's copy must be re-synced.
  '1.2.0': 'aa786ea9397c0b3bb8ad74018e12536fe755f17bf56a053cf33be9a692c02546',
  // MUT-1232: every moment names a goal (+ moment_accepted, moment_opened, entry_logged, checkin_on, passkey_added) and a goalWindowDays. The phone's copy must be re-synced.
  '1.3.0': 'f26856f076660398db6174a44675f59d6bffafd7196ca38d6f539b5d7903448d',
  // MUT-1233: `newsHoldDays: 5` on tip.scan, tip.bank_texts and tip.portal (a feature tip waits after the product news that covers it). The phone's copy must be re-synced.
  '1.4.0': '629b6b0f31f6cabd539e42136f0f414a9aea73ebad4ac9f113572891f4bfb65b',
  // MUT-609: ask.invite_accountant is a discovery moment the server decides (inviteAccountantEligible), no longer a client-named commercial one. The phone's copy must be re-synced (MUT-1249).
  '1.5.0': 'a945e502d2d20b8b77c6285af822f95c99a7919e77ce31c10cc7ee0fc8416af1',
  // MUT-1209: + tip.voice (client detector voice_onboarding, phone) and six prompt tips on the ladder: tip.widgets, tip.malafat, tip.co_owners, tip.tax_authority, tip.claude, tip.invoicing. The phone's copy must be re-synced.
  '1.6.0': '708dc7f86fdf21fbc2ca35b33491bee5e639945fe3518fc1ceb735d266fc70eb',
  // Release integration 2026-12-08: 1.6.0 above (MUT-1209) and MUT-1409's ask.business_type (client detector business_type_missing, portal), both built as 1.6.0, combined. The phone's copy must be re-synced.
  '1.7.0': '9cffa010eaa2e7777641baebdef3c3dac1aeec8f03eb215c44d7e174fdb7917b',
  // MUT-1437: ask.business_type also shows on the phone (surfaces phone, portal). The phone's copy must be re-synced.
  '1.8.0': '321e7bb0ce03ee8fc4934947e1403ee6ec56880f15292d4e510730198dd26ec7',
  // MUT-1696: + notice.pilot_recap and notice.pilot_starter (service, phone + portal, client detectors pilot_recap_due and pilot_starter_due). The phone's copy must be re-synced (MUT-1698).
  '1.9.0': 'a26fc68fc948b0f67a815b5338ed96abac564576de6fd3e10b9d5b8a83dfc233',
  // MUT-617: + push.receipts_ready, push.accountant_accepted, push.receipts_asked, push.period_ready (server push moments). The phone's copy must be re-synced.
  '1.10.0': 'a09ac9348d929e97dbd23c548edfdb3a07e179002f6e26f8b90eb93e91ca2777',
  // MUT-1995: + push.form101_sent (server push moment, accountant class). The phone's copy must be re-synced.
  '1.11.0': '991133b380e8c52ab6052b146164a719bd22252832cdbd2570ab98b32ed40b9e',
  // MUT-2001: + push.accountant_request, push.accountant_request_accepted (server push moments, accountant class). The phone's copy must be re-synced.
  '1.12.0': 'be644d41287fba5444bd9df11f51e42511690f744671d5e56483004c92a20ea5',
  // MUT-1647: + ask.receipt_ai_start, ask.receipt_ai_review (inline, named by the review) and ask.receipt_ai_home, three moments on the one receiptAi prompt key. The phone's copy must be re-synced.
  '1.13.0': '49cfe44ef7b0fb81383745fe2d7b5fff790c1ae256efcb3e2ead16a2576a8081',
  // MUT-2012/MUT-2010 (epic MUT-2005): + push.business_paper_expiring, push.quote_accepted (server push moments, service class). The phone's copy must be re-synced.
  '1.14.0': 'f3a7781f28ae30ed5e03f74cb375089200a55f70a4c4f2b403051bc1fb7a888d',
  // MUT-2381 (epic MUT-2316): + ask.marketing_email (consent; a step of the sign-up flow, never picked by the arbiter). The phone's copy must be re-synced.
  '1.15.0': '0617679227d6a0e5d46f963e43d5fd732dd92ce58daa33a84c55e15a506a1126',
  // MUT-1391 (epic MUT-432): + push.claude_review (server push moment, service class). The phone's copy must be re-synced (MUT-1393).
  '1.16.0': '2e1b6d20c2e6172c5e9d0cc9bf2d8772f905530e64a65a559657f30c5a264cf6',
  // MUT-2572: + push.quote_changes_asked. The phone's copy must be re-synced.
  '1.17.0': 'b707426b1d358b1726156d1fd8f568a0f6302183113afa390607a3387894a072',
  // MUT-2525 (epic MUT-2509): + push.approvals_waiting, push.expense_decided. The phone's copy is re-synced in MUT-2526.
  '1.18.0': '89e4ccfde24a32e5d51b0d69949e709a268e4d5382f4eaa90ac114303ef4d0bd',
  // MUT-2528 (epic MUT-2509): + push.member_joined and notice.joined_business (client detector joined_business, phone). The phone's copy is re-synced by the welcome's phone part.
  '1.19.0': 'bf58eb1e08341068e060051944dcab09f313e5a5fcceb099a3d0476672d6083e',
  // MUT-2519 (epic MUT-2509): + push.period_taken. The phone's copy is re-synced by the ticket's phone part.
  '1.20.0': '3be800accbcfbdce239f00a5f86e85dc78bcd03d7835c8689adb87eb1578b43a',
  // MUT-2523 (epic MUT-2509): + push.invoices_arrived. The phone's copy is re-synced by the ticket's phone part.
  '1.21.0': '02d3ed2eaa2bf65039d59c8c974ad2c44049d4a87092afd32ada38b7f0e160e2',
  // MUT-2526 (epic MUT-2509): + notice.expense_sent and notice.approvals_cleared (client detectors, phone).
  '1.22.0': '1a9df2819cf453cfe828c8742528392d83de28e8ae634d98b8a601ac037b15eb',
  // MUT-2687 (epic MUT-1840): + push.document_request, push.document_sent_back. The phone's copy is re-synced by the phone ticket.
  '1.23.0': 'ba617b44b197500425009c2399d7f7135bf523659af6361b9709fe7c5ae362c3',
  // MUT-2575 (epic MUT-1747): + push.payroll_hours_filed. The phone's copy is re-synced by MUT-2577.
  '1.24.0': '1d01026df44591da5e9d5afed85f2132434e9546212d5fdb3aea16e40c4812a5',
  // MUT-2696 (epic MUT-1840): + push.document_request_answered. The phone's copy is re-synced by the phone ticket.
  '1.25.0': '51f13a0d079b92407a19b19c38f71ebe9a71c5ca75a8fda9b1728e239ef5ffc1',
};

/** sha256 of budget-cases.json per its `version`, append-only, for the phone's copy (MUT-1225). */
const PINNED_CASES: Record<number, string> = {
  1: '41fa3a38b04db7c621a49935b4cd19fef1433a425597a8293038684a5c8cf05a',
  // MUT-609: the commercial-gap case names notice.trial (ask.invite_accountant is a discovery moment now). The phone's copy must be re-synced.
  2: '051ce6a135d20f5166c2b0c7893bdf6bffc21f65f3e76f2eba5b1652a570a689',
};

const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

describe('moments catalog contract', () => {
  it('pins the catalog’s bytes under its version', () => {
    const catalog = JSON.parse(readFileSync(CATALOG_PATH, 'utf8')) as { version: string };
    expect(Object.keys(PINNED_VERSIONS), `add a row for catalog version ${catalog.version}`).toContain(catalog.version);
    expect(sha256(CATALOG_PATH), 'catalog.json changed without a new version (bump it and append a row here)').toBe(PINNED_VERSIONS[catalog.version]);
  });

  it('pins the shared budget vectors under their version', () => {
    const table = JSON.parse(readFileSync(CASES_PATH, 'utf8')) as { version: number };
    expect(Object.keys(PINNED_CASES).map(Number)).toContain(table.version);
    expect(sha256(CASES_PATH), 'budget-cases.json changed without a new version').toBe(PINNED_CASES[table.version]);
  });
});

describe('moments telemetry contract (MUT-1226)', () => {
  const contract = JSON.parse(readFileSync('docs/analytics/events.json', 'utf8')) as { events: Record<string, { emitters: string[]; properties: Record<string, { values?: string[] }> }> };
  const catalog = JSON.parse(readFileSync(CATALOG_PATH, 'utf8')) as { moments: Array<{ id: string }> };

  it('lists every catalog id (dots as underscores) in moment_shown and moment_answered, so a new moment bumps the contract', () => {
    const ids = catalog.moments.map((m) => m.id.replace(/\./g, '_'));
    expect(contract.events.moment_shown.properties.moment.values).toEqual(ids);
    expect(contract.events.moment_answered.properties.moment.values).toEqual(ids);
  });

  it('is emitted by the portal and both apps, with the ledger answers', () => {
    expect(contract.events.moment_shown.emitters).toEqual(['portal', 'ios', 'android']);
    expect(contract.events.moment_answered.emitters).toEqual(['portal', 'ios', 'android']);
    expect(contract.events.moment_answered.properties.answer.values).toEqual(['later', 'accept', 'stop', 'keep', 'fewer', 'turn_off', 'ignored', 'fewer_like_this', 'undo']);
  });
});

describe('tips level telemetry contract (MUT-1248)', () => {
  const contract = JSON.parse(readFileSync('docs/analytics/events.json', 'utf8')) as { events: Record<string, { emitters: string[]; properties: Record<string, { values?: string[] }> }> };

  it('tips_level_changed carries from, to and source, from the portal and both apps', () => {
    const event = contract.events.tips_level_changed;
    expect(event.emitters).toEqual(['portal', 'ios', 'android']);
    expect(Object.keys(event.properties)).toEqual(['from', 'to', 'source']);
    expect(event.properties.from.values).toEqual(['more', 'normal', 'fewer', 'off']);
    expect(event.properties.to.values).toEqual(['more', 'normal', 'fewer', 'off']);
  });
});
