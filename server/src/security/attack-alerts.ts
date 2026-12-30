import { createHmac } from 'node:crypto';
import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { requestClientIp, type RequestPathSettings, type SessionKind } from '../auth/sessions.js';
import type { Mailer } from '../email/ports.js';
import type { Logger } from '../logger.js';
import { authLog } from '../observability/auth-log.js';
import { profileOwnerOf } from '../personal-profile.js';
import type { JsonObject, LedgerStore, SecurityAlertKind, SecurityIncidentRecord, SecurityIncidentSeverity, UserRecord } from '../repositories/ports.js';
import { deviceDigest, deviceLabel } from './device.js';

/**
 * MUT-1151 (ADR-420, SHAAM security appendix §20 and §9–11): tells a person at once about an attack or impersonation
 * attempt that could reach their account or their Tax Authority connection (a mail in their language and an in-app
 * alert in Me `securityAlerts`), counts failed sign-ins per IP and site-wide across instances, and opens incident
 * records. Called, and awaited, at the moment each event happens: Cloud Run may throttle work after the response.
 *
 * Never fails the request it rides on: every step logs its own error and carries on.
 */
export const ATTACK_POLICY = {
  windowMinutes: 10,
  ipFailures: 30,
  siteFailures: 200,
  /** Forged, replayed or expired Tax Authority callback states from one address in a window (MUT-710 gap 3). */
  callbackFailures: 10,
  /** Wrong second steps in the person's 15-minute window that make a `two_factor_failed` alert (once, at exactly this many). */
  secondStepFailuresAlert: 3,
  mailEveryMinutes: 60,
  unseenShown: 3,
  windowsKeptHours: 24,
  seenKeptDays: 90,
  devicesKeptDays: 400,
} as const;

export interface SecurityAlertsOptions {
  /** The unguarded store: the detector works beneath the guard, like sign-in. */
  store: LedgerStore;
  mailer: Mailer;
  logger: Logger;
  pepper: string;
  settings: RequestPathSettings;
  /** The portal's origin for the mail's link; null = the request's own origin. */
  portalOrigin: string | null;
  thresholds?: { ipFailures?: number; siteFailures?: number; callbackFailures?: number };
}

type RequestContext = Context<AppEnv>;

export class SecurityAlerts {
  private readonly ipFailures: number;
  private readonly siteFailures: number;
  private readonly callbackFailures: number;

  constructor(private readonly options: SecurityAlertsOptions) {
    this.ipFailures = options.thresholds?.ipFailures ?? ATTACK_POLICY.ipFailures;
    this.siteFailures = options.thresholds?.siteFailures ?? ATTACK_POLICY.siteFailures;
    this.callbackFailures = options.thresholds?.callbackFailures ?? ATTACK_POLICY.callbackFailures;
  }

  /** A wrong first step (password, passkey, code). Counts the bursts; a lockout of a known person alerts them. */
  async signInFailed(c: RequestContext, input: { user: UserRecord | null; lockedUntil: Date | null; method: string }): Promise<void> {
    const now = c.get('now')();
    await this.guarded('count sign-in failure', async () => {
      const windowStart = windowOf(now);
      const ipKey = this.ipKey(this.ip(c));
      const [ipCount, siteCount] = await Promise.all([
        this.options.store.security.countFailure('ip', ipKey, windowStart),
        this.options.store.security.countFailure('site', '*', windowStart),
      ]);
      // Exactly at the threshold, so each window opens one incident and logs one line per scope.
      if (ipCount === this.ipFailures) await this.attackSuspected(c, 'ip', ipKey, ipCount, windowStart);
      if (siteCount === this.siteFailures) await this.attackSuspected(c, 'site', '*', siteCount, windowStart);
    });
    if (input.user && input.lockedUntil) {
      const user = input.user;
      await this.alert(c, user, 'locked_out', { profileId: null, details: {} });
      await this.incident(c, { kind: 'account_locked', severity: 'low', dedupeKey: `account_locked:${user.id}:${hourOf(now)}`, subjectUserId: user.id, details: { method: input.method } });
    }
  }

  /**
   * The Tax Authority callback came back with a state that is forged, replayed or expired: nobody to tell (the state
   * names no one), but the trace is kept and a burst from one address opens an incident and the operator's alert.
   */
  async connectCallbackRejected(c: RequestContext): Promise<void> {
    const now = c.get('now')();
    authLog(this.options.logger, { kind: 'tax_authority.connect_failed', userId: null, outcome: 'bad_state', ip: this.ip(c), requestId: c.get('requestId') ?? null });
    await this.guarded('count forged callback', async () => {
      const windowStart = windowOf(now);
      const key = this.ipKey(this.ip(c));
      const count = await this.options.store.security.countFailure('callback', key, windowStart);
      if (count !== this.callbackFailures) return;
      authLog(this.options.logger, { kind: 'security.attack_suspected', userId: null, outcome: `callback:${count}`, ip: this.ip(c), requestId: c.get('requestId') ?? null });
      await this.incident(c, {
        kind: 'tax_authority_callback_forged',
        severity: 'high',
        dedupeKey: `tax_authority_callback_forged:${key}:${windowStart.toISOString()}`,
        details: { count, windowStart: windowStart.toISOString(), windowMinutes: ATTACK_POLICY.windowMinutes, ipKey: key },
      });
    });
  }

  /** A session was issued. A device this account hasn't used before alerts the person (not the very first sign-in). */
  async signedIn(c: RequestContext, user: UserRecord, sessionKind: SessionKind): Promise<void> {
    const userAgent = c.req.header('user-agent') ?? null;
    const seen = await this.options.store.security
      .recordDevice(user.id, deviceDigest(this.options.pepper, sessionKind, userAgent), c.get('now')())
      .catch((err: unknown) => {
        this.options.logger.error({ err, step: 'record sign-in device' }, 'security alert step failed');
        return 'known' as const;
      });
    if (seen === 'new') await this.alert(c, user, 'new_device', { profileId: null, details: { device: deviceLabel(sessionKind, userAgent) } });
  }

  /** A wrong second step. `failures`: the person's count in their window after it; `locked`: it locked the second step. */
  async secondStepFailed(c: RequestContext, user: UserRecord, failures: number, locked: boolean): Promise<void> {
    const now = c.get('now')();
    if (locked) {
      await this.alert(c, user, 'locked_out', { profileId: null, details: {} });
      // Medium: the first step (the password) was right.
      await this.incident(c, { kind: 'second_step_locked', severity: 'medium', dedupeKey: `second_step_locked:${user.id}:${hourOf(now)}`, subjectUserId: user.id, details: { failures } });
    } else if (failures === ATTACK_POLICY.secondStepFailuresAlert) {
      await this.alert(c, user, 'two_factor_failed', { profileId: null, details: {} });
    }
  }

  /** MUT-2584: a Barmajiyat account was connected by the person's own proof (a password or a mailed code). Which account is never said. */
  async identityLinked(c: RequestContext, user: UserRecord): Promise<void> {
    await this.alert(c, user, 'identity_linked', { profileId: null, details: {} });
  }

  /** Two-step sign-in turned off by the person, or reset by the operator. Already mailed (two-factor-changed): in-app only. */
  async twoFactorOff(c: RequestContext, user: UserRecord, by: 'person' | 'operator'): Promise<void> {
    await this.alert(c, user, by === 'operator' ? 'two_factor_reset' : 'two_factor_off', { profileId: null, details: {}, mail: false });
    if (by === 'operator') {
      await this.incident(c, { kind: 'two_factor_reset', severity: 'low', dedupeKey: `two_factor_reset:${user.id}:${c.get('requestId') ?? hourOf(c.get('now')())}`, subjectUserId: user.id, details: {} });
    }
  }

  /**
   * A profile's Tax Authority connection was made or cut, or a refresh was refused (`refusal`: only one that means the
   * consent is gone or misused, never an outage). Every owner of the profile is told. A refusal also opens a high incident
   * (the operator alert reads the log), and is told once for as long as the connection stays broken: its incident is keyed
   * by the access token that last worked, which a refresh or a new consent replaces. An owner the first refusal didn't
   * reach (the lookup or the alert failed) is told at a later one.
   */
  async taxAuthority(c: RequestContext | null, event: 'connected' | 'disconnected' | 'refresh_refused', organizationId: string, refusal?: { outcome: string; lastTokenExpiry: Date; at: Date }): Promise<void> {
    const kind: SecurityAlertKind = event === 'connected' ? 'tax_authority_connected' : event === 'disconnected' ? 'tax_authority_disconnected' : 'tax_authority_refresh_refused';
    const now = refusal?.at ?? (c ? c.get('now')() : new Date());
    let known: SecurityIncidentRecord | null = null;
    if (refusal) {
      const opened = await this.incident(c, { kind: 'tax_authority_refresh_refused', severity: 'high', dedupeKey: `tax_authority_refresh_refused:${organizationId}:${refusal.lastTokenExpiry.toISOString()}`, profileId: organizationId, details: { outcome: refusal.outcome }, at: now });
      if (opened && !opened.created) known = opened.incident;
      // Two requests refused together: the one that opened the incident is still telling them.
      if (known && now.getTime() - known.openedAt.getTime() < TELLING_MS) return;
    }
    let recipients: UserRecord[] = [];
    let profileName = '';
    await this.guarded('find profile owners', async () => {
      const profile = await this.options.store.organizations.getById(organizationId);
      if (!profile) return;
      profileName = profile.name;
      const ids = new Set<string>();
      const owner = profileOwnerOf(profile);
      if (owner) ids.add(owner);
      for (const o of await this.options.store.memberships.listOwnersOf([organizationId])) ids.add(o.userId);
      const people = await Promise.all([...ids].map((id) => this.options.store.users.getById(id)));
      recipients = people.filter((u): u is UserRecord => u !== null && u.status === 'ACTIVE');
    });
    // Mailed by this incident, or so shortly before it that `alert` held the mail back.
    const toldSince = known && new Date(known.openedAt.getTime() - ATTACK_POLICY.mailEveryMinutes * 60_000);
    for (const user of recipients) {
      let told = toldSince !== null;
      if (toldSince) await this.guarded('find who was told', async () => void (told = await this.options.store.security.mailedSince(user.id, kind, organizationId, toldSince)));
      if (!told) await this.alert(c, user, kind, { profileId: organizationId, details: { profileName }, at: now });
    }
  }

  private async attackSuspected(c: RequestContext, scope: 'ip' | 'site', key: string, count: number, windowStart: Date): Promise<void> {
    authLog(this.options.logger, { kind: 'security.attack_suspected', userId: null, outcome: `${scope}:${count}`, requestId: c.get('requestId') ?? null, ...(scope === 'ip' ? { ip: this.ip(c) } : {}) });
    await this.incident(c, {
      kind: scope === 'ip' ? 'credential_stuffing_ip' : 'credential_stuffing_site',
      severity: 'high',
      dedupeKey: `credential_stuffing:${scope}:${key}:${windowStart.toISOString()}`,
      details: { scope, count, windowStart: windowStart.toISOString(), windowMinutes: ATTACK_POLICY.windowMinutes, ...(scope === 'ip' ? { ipKey: key } : {}) },
    });
  }

  /** Records the in-app alert and, at most once per kind and business per hour, mails it. */
  private async alert(c: RequestContext | null, user: UserRecord, kind: SecurityAlertKind, input: { profileId: string | null; details: { device?: string; profileName?: string }; mail?: boolean; at?: Date }): Promise<void> {
    const now = input.at ?? (c ? c.get('now')() : new Date());
    await this.guarded(`security alert ${kind}`, async () => {
      const { store, mailer } = this.options;
      const alert = await store.security.addAlert({ userId: user.id, kind, profileId: input.profileId, details: input.details, at: now });
      if (input.mail === false) return;
      if (await store.security.mailedSince(user.id, kind, input.profileId, new Date(now.getTime() - ATTACK_POLICY.mailEveryMinutes * 60_000))) return;
      await store.security.markMailed(alert.id, now);
      const sent = await mailer.send({
        to: user.email,
        template: 'security-alert',
        locale: user.locale,
        vars: { kind, device: input.details.device ?? null, profileName: input.details.profileName ?? null, link: this.link(c, input.profileId) },
        idempotencyKey: `security-alert:${alert.id}`,
      });
      if (sent.status !== 'sent') this.options.logger.info({ template: 'security-alert', kind, outcome: sent.status }, 'security alert not sent');
    });
  }

  private async incident(c: RequestContext | null, input: { kind: string; severity: SecurityIncidentSeverity; dedupeKey: string; subjectUserId?: string; profileId?: string; details: JsonObject; at?: Date }): Promise<{ incident: SecurityIncidentRecord; created: boolean } | null> {
    let result: { incident: SecurityIncidentRecord; created: boolean } | null = null;
    await this.guarded(`security incident ${input.kind}`, async () => {
      const at = input.at ?? (c ? c.get('now')() : new Date());
      const { created, incident } = (result = await this.options.store.security.openIncident({ ...input, at }));
      if (created) this.options.logger.warn({ event: 'security_incident', incidentId: incident.id, kind: incident.kind, severity: incident.severity }, 'security incident opened');
    });
    return result;
  }

  private link(c: RequestContext | null, profileId: string | null): string {
    const origin = (this.options.portalOrigin ?? (c ? new URL(c.req.url).origin : '')).replace(/\/+$/, '');
    // A Tax Authority alert opens the profile's invoicing; an account alert, the page that sets a new password.
    return profileId ? `${origin}/p/${profileId}/you/invoicing` : `${origin}/recover`;
  }

  private ip(c: RequestContext): string {
    return requestClientIp((name) => c.req.header(name), this.options.settings);
  }

  /** An IP is personal data: the counters keep a keyed digest. */
  private ipKey(ip: string): string {
    return createHmac('sha256', this.options.pepper).update(`attack-ip:${ip}`).digest('hex').slice(0, 32);
  }

  private async guarded(what: string, run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (err) {
      this.options.logger.error({ err, step: what }, 'security alert step failed');
    }
  }
}

/** Hourly (index.ts): the counters a day on, alerts 90 days after they were seen, devices unused for 400 days. */
export function pruneSecurity(store: Pick<LedgerStore, 'security'>, now: Date): Promise<void> {
  return store.security.prune({
    windowsBefore: new Date(now.getTime() - ATTACK_POLICY.windowsKeptHours * 3_600_000),
    seenBefore: new Date(now.getTime() - ATTACK_POLICY.seenKeptDays * 86_400_000),
    devicesBefore: new Date(now.getTime() - ATTACK_POLICY.devicesKeptDays * 86_400_000),
  });
}

export function windowOf(at: Date): Date {
  const ms = ATTACK_POLICY.windowMinutes * 60_000;
  return new Date(Math.floor(at.getTime() / ms) * ms);
}

/** How long after a refusal opened its incident the others leave the telling to it. */
const TELLING_MS = 60_000;

const hourOf = (at: Date): string => at.toISOString().slice(0, 13);
