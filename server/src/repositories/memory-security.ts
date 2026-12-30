import { randomUUID } from 'node:crypto';
import type { SecurityAlertRecord, SecurityIncidentRecord, SecurityRepository } from './ports.js';

const copyAlert = (a: SecurityAlertRecord): SecurityAlertRecord => ({ ...a, details: { ...a.details } });
const copyIncident = (i: SecurityIncidentRecord): SecurityIncidentRecord => ({ ...i, details: structuredClone(i.details) });

/** MUT-1151 (ADR-420): the attack detector's tables in memory, one definition with the Postgres one (the contract tests). */
export class MemorySecurity implements SecurityRepository {
  readonly #devices = new Map<string, { userId: string; firstSeenAt: Date; lastSeenAt: Date }>();
  readonly #windows = new Map<string, { windowStart: Date; count: number }>();
  readonly #alerts = new Map<string, SecurityAlertRecord>();
  readonly #incidents = new Map<string, SecurityIncidentRecord>();

  recordDevice: SecurityRepository['recordDevice'] = async (userId, deviceDigest, at) => {
    const key = `${userId}\n${deviceDigest}`;
    const existing = this.#devices.get(key);
    if (existing) {
      if (at > existing.lastSeenAt) existing.lastSeenAt = at;
      return 'known';
    }
    const hadAny = [...this.#devices.values()].some((d) => d.userId === userId);
    this.#devices.set(key, { userId, firstSeenAt: at, lastSeenAt: at });
    return hadAny ? 'new' : 'first';
  };

  countFailure: SecurityRepository['countFailure'] = async (scope, key, windowStart) => {
    const id = `${scope}\n${key}\n${windowStart.toISOString()}`;
    const row = this.#windows.get(id) ?? { windowStart, count: 0 };
    row.count += 1;
    this.#windows.set(id, row);
    return row.count;
  };

  addAlert: SecurityRepository['addAlert'] = async (input) => {
    const alert: SecurityAlertRecord = { id: randomUUID(), userId: input.userId, kind: input.kind, profileId: input.profileId, details: { ...input.details }, createdAt: input.at, mailedAt: null, seenAt: null };
    this.#alerts.set(alert.id, alert);
    return copyAlert(alert);
  };

  mailedSince: SecurityRepository['mailedSince'] = async (userId, kind, profileId, since) =>
    [...this.#alerts.values()].some((a) => a.userId === userId && a.kind === kind && a.profileId === profileId && a.mailedAt !== null && a.mailedAt >= since);

  markMailed: SecurityRepository['markMailed'] = async (id, at) => {
    const alert = this.#alerts.get(id);
    if (alert) alert.mailedAt = at;
  };

  unseenAlerts: SecurityRepository['unseenAlerts'] = async (userId, limit) =>
    [...this.#alerts.values()]
      .filter((a) => a.userId === userId && a.seenAt === null)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
      .slice(0, limit)
      .map(copyAlert);

  markSeen: SecurityRepository['markSeen'] = async (userId, through, at) => {
    let count = 0;
    for (const a of this.#alerts.values()) {
      if (a.userId === userId && a.seenAt === null && a.createdAt <= through) {
        a.seenAt = at;
        count += 1;
      }
    }
    return count;
  };

  openIncident: SecurityRepository['openIncident'] = async (input) => {
    const existing = [...this.#incidents.values()].find((i) => i.dedupeKey === input.dedupeKey);
    if (existing) return { incident: copyIncident(existing), created: false };
    const incident: SecurityIncidentRecord = {
      id: randomUUID(),
      kind: input.kind,
      severity: input.severity,
      dedupeKey: input.dedupeKey,
      subjectUserId: input.subjectUserId ?? null,
      profileId: input.profileId ?? null,
      details: structuredClone(input.details),
      openedAt: input.at,
      closedAt: null,
      closedNote: null,
    };
    this.#incidents.set(incident.id, incident);
    return { incident: copyIncident(incident), created: true };
  };

  listIncidents: SecurityRepository['listIncidents'] = async ({ open, limit }) =>
    [...this.#incidents.values()]
      .filter((i) => !open || i.closedAt === null)
      .sort((a, b) => b.openedAt.getTime() - a.openedAt.getTime() || b.id.localeCompare(a.id))
      .slice(0, limit)
      .map(copyIncident);

  closeIncident: SecurityRepository['closeIncident'] = async (id, note, at) => {
    const incident = this.#incidents.get(id);
    if (!incident) return null;
    if (incident.closedAt === null) {
      incident.closedAt = at;
      incident.closedNote = note;
    }
    return copyIncident(incident);
  };

  prune: SecurityRepository['prune'] = async ({ windowsBefore, seenBefore, devicesBefore }) => {
    for (const [key, w] of this.#windows) if (w.windowStart < windowsBefore) this.#windows.delete(key);
    for (const [key, a] of this.#alerts) if (a.seenAt !== null && a.seenAt < seenBefore) this.#alerts.delete(key);
    for (const [key, d] of this.#devices) if (d.lastSeenAt < devicesBefore) this.#devices.delete(key);
  };

  /** MUT-333 purge: the person's alerts and devices go; incidents stay, naming no one. */
  forgetPerson(userId: string): void {
    for (const [key, a] of this.#alerts) if (a.userId === userId) this.#alerts.delete(key);
    for (const [key, d] of this.#devices) if (d.userId === userId) this.#devices.delete(key);
    for (const i of this.#incidents.values()) if (i.subjectUserId === userId) i.subjectUserId = null;
  }
}
