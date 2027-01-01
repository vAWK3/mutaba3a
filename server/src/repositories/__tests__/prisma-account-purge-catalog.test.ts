import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { closureDeadline, GRACE_MS } from '../../accounts/closure.js';
import { PrismaLedgerStore } from '../prisma.js';
import { PURGE_PROFILE_TABLES, PURGE_PROFILE_TABLES_EXEMPT, PURGE_UNKEYED_USER_COLUMNS, PURGE_USER_COLUMNS } from '../prisma-purge-tables.js';

/**
 * MUT-333 AC4/AC5 (R14), against Postgres itself: every table the schema has is known to the purge, and after a
 * purge no value anywhere in the database names the person: their id, email or name, in any text, uuid, JSON or
 * array column of any table. The catalog is read, never listed here, so a table added later is checked too.
 */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma account purge catalog (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const db = new PrismaClient({ datasources: { db: { url } } });
  const store = PrismaLedgerStore.connect(url);
  /** Only with the engine on does a payment hold a purge. */
  const guarded = PrismaLedgerStore.connect(url, { billingEngine: true });
  afterAll(async () => {
    await db.$disconnect();
    await store.disconnect();
    await guarded.disconnect();
  });

  /** Kept on purpose, with no person in them (D9): stripe_events are event ids, email_deliveries digests. */
  const OUTSIDE_PROFILES = new Set(['_prisma_migrations', 'users', 'organizations', 'sessions', 'inbox_entries', 'user_idempotency_keys', 'terms_acceptances', 'billing_accounts', 'account_setup_tokens', 'signup_reviews', 'stripe_events', 'email_deliveries', 'email_suppressions', 'passkeys', 'webauthn_challenges', 'user_feature_grants',
    // MUT-434: a person's grants and decided requests cascade with them (PURGE_USER_COLUMNS), codes and tokens with the
    // grant; clients are anonymous registrations naming no one.
    'oauth_clients', 'oauth_authorization_requests', 'oauth_grants', 'oauth_codes', 'oauth_tokens',
    // MUT-593: a confidential client's used assertion ids name only the client; they cascade with it.
    'oauth_client_assertions',
    // MUT-1224 (ADR-441/442): the moments ledger is a person's own and goes with them (PURGE_USER_COLUMNS, ON DELETE CASCADE);
    // the operator's switches and their audit trail are product-wide and name no one (the changer is a display label).
    'moment_events', 'moment_switches', 'moment_switch_changes',
    // MUT-2083 (ADR-631): the bell's events are a person's own and go with them (PURGE_USER_COLUMNS, ON DELETE CASCADE); no profile key, no names.
    'notification_events',
    // MUT-2768: a person's own names for vendors go with them (PURGE_USER_COLUMNS, ON DELETE CASCADE); no profile key.
    'person_vendor_aliases',
    // MUT-1233: a month's product-news issue is the operator's own text for everyone; it names no one (the approver is a display label).
    'product_news_issues',
    // MUT-2052 (ADR-745): the campaign mails sent to a person go with them (PURGE_USER_COLUMNS, ON DELETE CASCADE), the clicks with their send.
    'mail_sends', 'mail_clicks',
    // MUT-1240: a thread's messages and operator reads cascade with the thread (which goes with the person and the profile);
    // saved replies and the desk's settings are the operators' own and name no one.
    'support_messages', 'support_thread_views', 'support_saved_replies', 'support_settings',
    // MUT-2257 (ADR-661): the review desk has no profile; its records name a reviewer only by plain ids (anonymized) and the
    // public name he consented to show; his profile goes with him (PURGE_USER_COLUMNS).
    'review_items', 'review_versions', 'review_decisions', 'review_events', 'reviewer_profiles',
    // MUT-792: a statement read's choices carry no profile column; they cascade with their read (which cascades with the profile).
    'bank_statement_choices',
    // MUT-595: a Sign in with Malafat attempt; the person's own go with them (PURGE_USER_COLUMNS), the rest name no one.
    'malafat_sign_ins',
    // MUT-618: emailed sign-in codes; the person's own go with them (PURGE_USER_COLUMNS), the rest name an address for a day.
    'sign_in_codes',
    // MUT-780: a person's phone push tokens go with them (PURGE_USER_COLUMNS).
    'push_devices',
    // MUT-980: an accountant's message templates, their bodies and office name go with them (PURGE_USER_COLUMNS, ON DELETE CASCADE).
    'accountant_message_templates', 'accountant_message_template_bodies', 'accountant_message_settings',
    // MUT-1407: an accountant's numbering ranges go with them (PURGE_USER_COLUMNS, ON DELETE CASCADE); they name no profile.
    'accountant_numbering_ranges',
    // MUT-2001 (ADR-626): an accountant's client requests have no profile key; the accountant's go with them and the target's id
    // is anonymised (PURGE_USER_COLUMNS), the address is cleared when the target's account closes.
    'accountant_client_requests',
    // MUT-981: the person's sends, their deliveries and messages, and mutes (PURGE_USER_COLUMNS, ON DELETE CASCADE).
    'accountant_message_sends', 'accountant_message_deliveries', 'accountant_message_mutes',
    // MUT-1002: the daily check-in send log, the person's own (PURGE_USER_COLUMNS).
    'daily_checkin_sends',
    // MUT-710: a person's two-step sign-in, recovery codes and challenges go with them (PURGE_USER_COLUMNS).
    'two_factor', 'two_factor_recovery_codes', 'two_factor_challenges',
    // MUT-735 (ADR-281): a payer's counters go by subjectKey in the purge; route statistics name no person.
    'usage_counters', 'usage_week_counters', 'route_usage_daily',
    // MUT-532: a person's pauses, stay offer and cancels go with them (PURGE_USER_COLUMNS).
    'billing_retention_events',
    // MUT-734: a person's plan changes go with them (PURGE_USER_COLUMNS, also ON DELETE CASCADE).
    'billing_plan_changes',
    // MUT-1102: a person's pilot-end notices go with them and with their pilot grant (PURGE_USER_COLUMNS, ON DELETE CASCADE).
    'pilot_end_notices',
    // MUT-1093: ECB rates by day are public reference data (no profile, no person).
    'fx_daily_rates',
    // MUT-667: Bank of Israel representative rates are public reference data (no profile, no person).
    'representative_rates',
    // MUT-560: a share link's viewers name no person and no profile; they cascade with their link (share_links).
    'share_link_viewers',
    // MUT-950: the operator's plan-limit changes are product-wide; they name no person (createdBy is a label) and no profile.
    'plan_limit_changes',
    // MUT-580: a person's referral and partner links go with them; referrals they brought keep only a key (PURGE_USER_COLUMNS).
    'partner_links', 'referrals',
    // MUT-585: a partner's terms acceptances go with him (PURGE_USER_COLUMNS).
    'partner_terms_acceptances',
    // MUT-1065: the partner terms' status changes are product-wide; they name no profile (createdBy is a label, as plan_limit_changes).
    'partner_terms_status_changes',
    // MUT-581: paid invoices stay as payment truth with no person, card or payer (PURGE_USER_COLUMNS anonymize).
    'billing_invoices',
    // MUT-1112: a person's consent answers go with them (PURGE_USER_COLUMNS); the counters name no person and no time.
    'consent_answers', 'consent_counts', 'consent_events',
    // MUT-1151: a person's security alerts and devices go with them (PURGE_USER_COLUMNS); failure windows name an IP
    // digest only; incidents stay with no person (PURGE_UNKEYED_USER_COLUMNS).
    'security_alerts', 'sign_in_devices', 'auth_failure_windows', 'security_incidents',
    // MUT-1549: an office member's client scope names the office and the person; it goes with either (PURGE_USER_COLUMNS, ON DELETE CASCADE).
    'office_member_scopes',
    // MUT-1245 / MUT-1711: a call and a read mark belong to their thread (which cascades with the person's and the profile's);
    // the person's own read marks go with them (PURGE_USER_COLUMNS), an offered call keeps no offerer.
    'support_calls', 'support_thread_reads',
    // MUT-1738: a Malafat integration's step-up keys go with it (ON DELETE CASCADE, and 'integrations' is purged with the profile);
    // the used-token ids (no foreign key) are deleted by their integration in the purge, and name no person.
    'integration_step_up_keys', 'step_up_jtis',
    // MUT-2339: the day of a person's last collections push goes with the person (PURGE_USER_COLUMNS).
    'collection_push_log',
    // MUT-2398: Makhzan's webhooks hold ids and codes and go after 30 days; an office's reading numbers hold its id and two counters.
    'makhzan_events', 'document_type_readings',
    // BAR-38: the person's Identity link goes with them (PURGE_USER_COLUMNS, ON DELETE CASCADE); no profile key.
    'barmajiyat_identities',
    // MUT-2653 (ADR-797): the billing engine's tables, keyed by account, organization and Identity uid, never by profile
    // column or users. The purge closes them out (billing/engine/closure.ts): people, invites and requests to pay go; a
    // billing account is deleted, or anonymized where it has bills; finished payment commands and replayed answers naming
    // the person go; bills (charges, documents), a deleted profile's empty state and events name no one.
    'suite_people', 'suite_accounts', 'suite_manager_invites', 'suite_payer_requests', 'suite_orgs', 'suite_charges', 'suite_documents', 'suite_payments', 'suite_answers', 'suite_events']);

  describe('Prisma account purge catalog (MUT-333)', () => {
    it('knows every table with an organizationId column', async () => {
      const rows = await db.$queryRaw<Array<{ table_name: string }>>`SELECT c.table_name FROM information_schema.columns c JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.column_name = 'organizationId'`;
      const known = new Set<string>([...PURGE_PROFILE_TABLES, ...Object.keys(PURGE_PROFILE_TABLES_EXEMPT)]);
      expect(rows.map((r) => r.table_name).filter((t) => !known.has(t))).toEqual([]);
      // ...and no listed table has gone (a stale name would make the purge's DELETE fail).
      expect([...known].filter((t) => !rows.some((r) => r.table_name === t))).toEqual([]);
    });

    it('knows every foreign key to users', async () => {
      const rows = await db.$queryRaw<Array<{ table: string; column: string }>>`
        SELECT c.relname AS table, a.attname AS column
          FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
          JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
         WHERE k.contype = 'f' AND k.confrelid = 'public.users'::regclass`;
      const found = rows.map((r) => `${r.table}.${r.column}`).sort();
      expect(found).toEqual(Object.keys(PURGE_USER_COLUMNS).sort());
    });

    it('knows every table there is, profile or not', async () => {
      const rows = await db.$queryRaw<Array<{ tablename: string }>>`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;
      const known = new Set<string>([...PURGE_PROFILE_TABLES, ...Object.keys(PURGE_PROFILE_TABLES_EXEMPT), ...OUTSIDE_PROFILES]);
      expect(rows.map((r) => r.tablename).filter((t) => !known.has(t))).toEqual([]);
    });

    it('leaves no value naming the person anywhere once the purge and the storage queue are done (AC4, AC5, R14)', async () => {
      const unique = randomUUID().slice(0, 8);
      const T0 = new Date(Date.UTC(2026, 9, 24, 10));
      const DUE = new Date(T0.getTime() + GRACE_MS + 1000);
      const displayName = `Zeina Catalog ${unique}`;
      const firm = await store.organizations.create({ name: 'Firm', slug: `firm-${unique}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
      const { user, personalOrganization } = await store.users.create({
        email: `zeina-${unique}@catalog.ps`,
        displayName,
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
        locale: 'ar',
        organizationId: firm.id,
        personal: { name: `Personal ${unique}`, slug: `personal-${unique}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
        at: T0,
      });
      const session = await store.sessions.create({ userId: user.id, tokenDigest: randomUUID().replace(/-/g, '').padEnd(64, '0'), kind: 'cookie', at: T0, idleExpiresAt: DUE, absoluteExpiresAt: DUE, userAgent: 'catalog' });
      for (const organizationId of [personalOrganization.id, firm.id]) {
        const expense = await store.expenses.create({ organizationId, occurredOn: '2026-10-20', amountMinor: 1_000n, currency: 'ILS', title: 'Paper', vendor: 'Kiosk', categoryId: null, customerId: null, projectId: null, notes: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: user.id }, T0);
        await store.expenseReceipts.create({ organizationId, expenseId: expense.id, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-10-20', uploadedByUserId: user.id, requestId: null }, T0);
        await store.conversions.create({ organizationId, occurredOn: '2026-10-20', amountMinor: 100n, currency: 'USD', toAmountMinor: 360n, toCurrency: 'ILS', notes: null, createdByUserId: user.id }, T0);
        await store.expenseGroups.create({ organizationId, name: 'Trip', startOn: '2026-10-01', endOn: null, notes: null, createdByUserId: user.id }, T0);
      }
      // MUT-115: a passkey, a session it opened and an open creation challenge go with the person.
      const passkey = await store.passkeys.create({ userId: user.id, credentialId: `cred-${unique}`, publicKey: new Uint8Array([1]), signCount: 0, transports: ['internal'], deviceType: 'multiDevice', backedUp: true, aaguid: '00000000-0000-0000-0000-000000000000', name: displayName.slice(0, 64), at: T0, limit: 10, audit: [] });
      await store.sessions.create({ userId: user.id, tokenDigest: randomUUID().replace(/-/g, '').padEnd(64, '2'), kind: 'device', at: T0, idleExpiresAt: DUE, absoluteExpiresAt: DUE, userAgent: null, passkeyId: passkey.id });
      await store.passkeys.createChallenge({ challenge: `challenge-${unique}`, purpose: 'creation', userId: user.id, at: T0, expiresAt: DUE });
      // MUT-433 (C1): an operator-granted feature flag goes with the person (FK cascade).
      await store.features.grant({ userId: user.id, feature: 'agent_access', grantedBy: 'admin', at: T0, audit: [] });
      await store.inboxEntries.create({ userId: user.id, kind: 'INCOME', amountMinor: 500n, currency: 'ILS', occurredOn: '2026-10-20', note: 'cash', captureSource: null }, T0);
      await store.users.acceptTerms({ userId: user.id, version: '2026-10-19', locale: 'ar', textSha256: 'f'.repeat(64), surface: 'portal', clientRelease: null, at: T0, audit: [firm.id, personalOrganization.id].map((organizationId) => ({ organizationId, actorType: 'USER', actorId: user.id, action: 'user.terms_accepted', entityType: 'user', entityId: user.id, requestId: null })) });
      await store.audit.append({ organizationId: firm.id, actorType: 'ADMIN', actorId: null, action: 'user.created', entityType: 'user', entityId: user.id, metadata: { email: user.email, displayName }, requestId: null });
      await store.audit.append({ organizationId: firm.id, actorType: 'SYSTEM', actorId: null, action: 'billing.account_linked', entityType: 'billing_account', entityId: randomUUID(), metadata: { userId: user.id }, requestId: null });
      await store.billing.saveAccount({ stripeCustomerId: `cus_${unique}`, userId: user.id, country: 'IL', currency: 'ILS', at: T0, linkAudit: [] });
      // MUT-1483 / MUT-1725 / MUT-1549: a cheque read for the personal profile (deleted with it, drawer and payee included), rows the
      // office wrote or amended in both profiles (the firm survives, so its row keeps no person), and the person's office client scope.
      await db.$executeRaw`INSERT INTO "cheque_intakes" ("id", "organizationId", "classifiedAs", "fields", "directionScore", "readId", "receivedOn", "createdAt", "updatedAt")
        VALUES (${randomUUID()}::uuid, ${personalOrganization.id}::uuid, 'UNSORTED', ${JSON.stringify({ drawerName: { value: displayName, confidence: 0.9 } })}::jsonb, 0.5, ${randomUUID()}::uuid, '2026-10-20', ${T0}, ${T0})`;
      for (const organizationId of [personalOrganization.id, firm.id]) {
        await db.$executeRaw`INSERT INTO "office_entries" ("id", "organizationId", "entityType", "entityId", "createdByUserId", "updatedByUserId", "recordedAt")
          VALUES (${randomUUID()}::uuid, ${organizationId}::uuid, 'expense', ${randomUUID()}::uuid, ${user.id}::uuid, ${user.id}::uuid, ${T0})`;
      }
      await db.$executeRaw`INSERT INTO "office_member_scopes" ("officeOrganizationId", "userId", "allClients", "updatedAt") VALUES (${firm.id}::uuid, ${user.id}::uuid, true, ${T0})`;
      // BAR-38 / MUT-2009: an Identity link, and an import they uploaded in each profile.
      await store.barmajiyatIdentities.link({ uid: `uid-${unique}`, userId: user.id, proof: 'EMAIL', at: T0, audit: [] });
      for (const organizationId of [personalOrganization.id, firm.id]) {
        await db.contactImport.create({ data: { id: randomUUID(), organizationId, createdByUserId: user.id, kind: 'CUSTOMERS', format: 'CSV', sizeBytes: 10, rowCount: 1, expiresAt: DUE, createdAt: T0, updatedAt: T0 } });
      }
      await store.accountSetup.issueSignup({ email: user.email, locale: 'ar', domainClass: 'BUSINESS', domainReasons: [], tokenDigest: randomUUID().replace(/-/g, '').padEnd(64, '1'), at: T0, expiresAt: DUE });
      const claim = await store.idempotency.claim({ organizationId: firm.id, key: `key-${unique}`, operation: 'POST /v1/expenses', fingerprint: 'f'.repeat(64), at: T0 });
      expect(claim).toBeTruthy();
      await store.idempotency.complete({ organizationId: firm.id, key: `key-${unique}`, responseStatus: 201, responseBody: { createdByUserId: user.id }, at: T0 });

      // MUT-735 (ADR-281): their usage as the payer, and as the actor on the firm (which survives): neither may name them.
      await store.usage.record({ occurredAt: T0, month: '2026-10', subjectKey: `user:${user.id}`, actorUserId: user.id, organizationId: personalOrganization.id, kind: 'SCAN', detail: 'LIBRARY', plan: 'solo', door: 'PORTAL', entityKey: randomUUID() }, null);
      await store.usage.record({ occurredAt: T0, month: '2026-10', subjectKey: `org:${firm.id}`, actorUserId: user.id, organizationId: firm.id, kind: 'DOCUMENT_ISSUED', detail: 'TAX_INVOICE', plan: 'none', door: 'PORTAL', entityKey: randomUUID() }, null);

      // MUT-2653: the billing engine's records of them, in all ten tables: a billing account with a bill (anonymized) and one
      // without (deleted), an invite, a request to pay, their person row, a replayed answer and a paid step's command.
      const uid = `uid-${unique}`;
      await db.user.update({ where: { id: user.id }, data: { emailVerifiedAt: T0 } });
      const billTo = { legalName: displayName, email: user.email, address: { country: 'IL' } };
      const billed = `ba-${unique}`;
      for (const id of [billed, `ba2-${unique}`]) await db.suiteAccount.create({ data: { id, name: displayName, billTo, currency: 'ILS', ownerUid: uid, createdAt: T0 } });
      await db.suiteManagerInvite.create({ data: { id: `mi-${unique}`, accountId: `ba2-${unique}`, email: user.email, expiresOn: '2026-11-07' } });
      await db.suitePayerRequest.create({ data: { id: `pr-${unique}`, orgId: firm.id, email: user.email, lines: [], askedBy: uid, expiresAt: DUE } });
      await db.suitePerson.create({ data: { uid, email: user.email } });
      await db.suiteOrg.create({ data: { orgId: personalOrganization.id, day: '2026-10-24', state: { links: [{ accountId: billed, from: '2026-10-01' }], lines: [], counted: [], soldTo: { legalName: displayName, address: { country: 'IL' } } }, accountIds: [billed] } });
      // BAR-219: another's organization paid from their account, with this month's bill-to kept in their name.
      const client = randomUUID();
      await db.suiteOrg.create({ data: { orgId: client, day: '2026-10-24', state: { links: [{ accountId: billed, from: '2026-10-01' }], lines: [], counted: [], soldTo: { legalName: 'Client', address: { country: 'IL' } }, billed: { [`${billed}|2026-10`]: { to: { legalName: displayName, address: { country: 'IL' } } } } }, accountIds: [billed] } });
      await db.suiteCharge.create({ data: { orgId: firm.id, line: 'mtb3a.solo', month: '2026-10', accountId: billed, currency: 'ILS', amountMinor: 100, taxMinor: 18, totalMinor: 118, status: 'paid', invoiceId: `inv-${unique}` } });
      await db.suiteDocument.create({ data: { id: `inv-${unique}`, accountId: billed, period: '2026-10', issuedOn: '2026-10-04', currency: 'ILS', amountMinor: 100, taxMinor: 18, totalMinor: 118, status: 'paid', issuer: 'mtb3a', billTo: { legalName: displayName, address: { country: 'IL' } }, lines: [{ orgId: firm.id, line: 'mtb3a.solo', month: '2026-10' }] } });
      // A voided bill of somebody else's account, made out to the profile that goes: no charge points at it any more.
      await db.suiteAccount.create({ data: { id: `ba3-${unique}`, name: 'Other', billTo: { legalName: 'Other', email: 'other@example.test', address: { country: 'IL' } }, currency: 'ILS', ownerUid: `other-${unique}`, createdAt: T0 } });
      await db.suiteDocument.create({ data: { id: `void-${unique}`, accountId: `ba3-${unique}`, period: '2026-10', issuedOn: '2026-10-04', currency: 'ILS', amountMinor: 100, taxMinor: 18, totalMinor: 118, status: 'void', issuer: 'mtb3a', billTo: { legalName: displayName, address: { country: 'IL' } }, billToOf: personalOrganization.id, lines: [] } });
      await db.suitePayment.create({ data: { id: `pay-${unique}`, kind: 'step', accountId: billed, orgIds: [firm.id], command: { op: 'putLine', args: [], person: { uid, email: user.email }, key: 'k', hash: 'h', status: 200 }, currency: 'ILS', lines: [], taxMinor: 0, totalMinor: 0, status: 'declined', createdAt: T0 } });
      await db.suiteAnswer.create({ data: { key: `answer-${unique}`, hash: 'h', status: 200, body: { id: billed, ownerUid: uid, billTo }, createdAt: T0 } });
      await db.suiteEvent.create({ data: { id: `ev-${unique}`, orgId: personalOrganization.id, type: 'entitlements.changed', version: 1, at: T0, nextAt: T0 } });

      await store.users.requestClosure({ userId: user.id, at: T0, deleteAfter: closureDeadline(T0), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
      await store.accountPurge.claim(user.id, DUE);
      // BAR-219: on somebody else's account, a payment for the profile that goes, one that puts another under it, one of a bill in its
      // name, and one of a client already under it each hold the purge.
      const under = randomUUID();
      await db.suiteOrg.create({ data: { orgId: under, day: '2026-10-24', state: { links: [{ accountId: `ba3-${unique}`, from: '2026-10-01', group: personalOrganization.id.toUpperCase() }], lines: [], counted: [] }, accountIds: [`ba3-${unique}`] } });
      for (const [orgIds, command, documentId] of [
        [[personalOrganization.id], null, null], [[client], { op: 'setPayer', args: [client, 'x', { accountId: 'x', group: personalOrganization.id }] }, null], [[client], null, `void-${unique}`], [[under], null, null],
      ] as const) {
        const { id } = await db.suitePayment.create({ data: { id: `pay-${randomUUID()}`, kind: 'step', accountId: `ba3-${unique}`, orgIds: [...orgIds], ...(command ? { command } : {}), documentId, currency: 'ILS', lines: [], taxMinor: 0, totalMinor: 1, status: 'pending', createdAt: T0 } });
        expect(await guarded.accountPurge.planOf(user.id, DUE)).toMatchObject({ billingWaits: true });
        await db.suitePayment.delete({ where: { id } });
      }
      expect(await guarded.accountPurge.planOf(user.id, DUE)).toMatchObject({ billingWaits: false });
      await db.suiteOrg.delete({ where: { orgId: under } });
      const outcome = await store.accountPurge.purge(user.id, DUE);
      for (const id of outcome!.deleteProfileIds) await store.accountPurge.finishStoragePurge(id);

      const needles = [user.id, user.email, displayName, personalOrganization.id, uid];
      const columns = await db.$queryRaw<Array<{ table_name: string; column_name: string }>>`
        SELECT table_name, column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name <> '_prisma_migrations'
           AND data_type IN ('text', 'character varying', 'uuid', 'jsonb', 'json', 'ARRAY')`;
      const hits: string[] = [];
      for (const { table_name: table, column_name: column } of columns) {
        for (const needle of needles) {
          const [row] = await db.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*) AS n FROM "${table}" WHERE "${column}"::text LIKE $1`, `%${needle}%`);
          if (row && row.n > 0n) hits.push(`${table}.${column} ~ ${needle === user.id ? 'user id' : needle === personalOrganization.id ? 'personal profile id' : needle}`);
        }
      }
      // D8: the audit trail on a surviving profile keeps a tombstone: the bare user id as actor or subject, with
      // nothing else (no metadata, no email, no name). Everything else must be gone.
      const TOMBSTONE = new Set(['audit_events.actorId ~ user id', 'audit_events.entityId ~ user id']);
      expect(hits.filter((hit) => !TOMBSTONE.has(hit))).toEqual([]);
      // The firm is still there, with its records.
      expect(await store.organizations.getById(firm.id)).not.toBeNull();
      // MUT-2653: the bill stays; the account it was on names no one, and the one with no bill is gone.
      expect(await db.suiteCharge.count({ where: { invoiceId: `inv-${unique}` } })).toBe(1);
      expect(await db.suiteDocument.findUnique({ where: { id: `inv-${unique}` } })).toMatchObject({ billTo: { legalName: '', address: { country: 'IL' } } });
      expect((await db.suiteOrg.findUniqueOrThrow({ where: { orgId: client } })).state).toMatchObject({ soldTo: { legalName: 'Client' } });
      expect(await db.suiteAccount.findUnique({ where: { id: billed } })).toMatchObject({ name: '', ownerUid: '', billTo: { legalName: '', email: '', address: { country: 'IL' } } });
      expect(await db.suiteAccount.findUnique({ where: { id: `ba2-${unique}` } })).toBeNull();
      expect(PURGE_UNKEYED_USER_COLUMNS).toContain('receivables.createdByUserId');
    }, 60_000); // MUT-957: reads every text column of every table on a shared test database; 5 s was too tight under CI parallelism
  });
}
