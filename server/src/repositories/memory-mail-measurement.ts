import type { ConsentEventRecord, MailCampaignRecord, MailMeasurementRepository, MailSendRecord } from './ports.js';

const DAY_MS = 86_400_000;
const copy = (send: MailSendRecord): MailSendRecord => ({ ...send });

/** What the memory store knows about the people the mails went to. */
export interface MailPeople {
  has(userId: string): boolean;
  /** When the person's address was suppressed (a bounce or a complaint), or null. */
  suppressedAt(userId: string): Date | null;
  marketingHistory(userId: string): Promise<ConsentEventRecord[]>;
}

/** MUT-2052 (ADR-745): the campaign sends and clicks in memory, one definition with the Postgres one (the contract tests). */
export class MemoryMailMeasurement implements MailMeasurementRepository {
  readonly #sends = new Map<string, MailSendRecord>();
  readonly #clicks = new Map<string, { sendId: string; prefetch: boolean }>();
  readonly #people: MailPeople;

  constructor(people: MailPeople) {
    this.#people = people;
  }

  recordMailSend: MailMeasurementRepository['recordMailSend'] = async (input) => {
    if (this.#sends.has(input.id) || !this.#people.has(input.userId)) return false;
    this.#sends.set(input.id, { ...input, convertedAt: null, conversionClosedAt: null, optedOutAt: null });
    return true;
  };

  sendOf: MailMeasurementRepository['sendOf'] = async (id) => {
    const send = this.#sends.get(id);
    return send ? copy(send) : null;
  };

  recordClick: MailMeasurementRepository['recordClick'] = async ({ sendId, linkId, prefetch }) => {
    if (!this.#sends.has(sendId)) return 'repeat';
    const key = `${sendId}|${linkId}`;
    const existing = this.#clicks.get(key);
    if (existing && (!existing.prefetch || prefetch)) return 'repeat';
    this.#clicks.set(key, { sendId, prefetch });
    return 'new';
  };

  openConversions: MailMeasurementRepository['openConversions'] = async ({ after, limit }) =>
    [...this.#sends.values()]
      .filter((s) => s.feature !== null && s.convertedAt === null && s.conversionClosedAt === null && (after === null || s.id > after))
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .slice(0, limit)
      .map(copy);

  markConverted: MailMeasurementRepository['markConverted'] = async (id, at) => {
    const send = this.#sends.get(id);
    if (!send || send.convertedAt || send.conversionClosedAt) return false;
    send.convertedAt = at;
    return true;
  };

  closeConversion: MailMeasurementRepository['closeConversion'] = async (id, at) => {
    const send = this.#sends.get(id);
    if (send && !send.convertedAt && !send.conversionClosedAt) send.conversionClosedAt = at;
  };

  markOptedOut: MailMeasurementRepository['markOptedOut'] = async ({ userId, mail, at }) => {
    const last = [...this.#sends.values()].filter((s) => s.userId === userId && s.mail === mail).sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime() || (a.id < b.id ? 1 : -1))[0];
    if (last && !last.optedOutAt) last.optedOutAt = at;
  };

  measurement: MailMeasurementRepository['measurement'] = async (windowDays) => {
    const rows = new Map<string, MailCampaignRecord>();
    const clicked = new Set([...this.#clicks.values()].filter((c) => !c.prefetch).map((c) => c.sendId));
    for (const send of this.#sends.values()) {
      const key = `${send.mail}|${send.campaign}`;
      const row = rows.get(key) ?? { mail: send.mail, campaign: send.campaign, sent: 0, bounced: 0, clicked: 0, converted: 0, optedOut: 0, lastSentAt: send.sentAt };
      const inWindow = (at: Date) => at.getTime() >= send.sentAt.getTime() && at.getTime() <= send.sentAt.getTime() + windowDays * DAY_MS;
      const suppressedAt = this.#people.suppressedAt(send.userId);
      row.sent++;
      if (clicked.has(send.id)) row.clicked++;
      if (send.convertedAt) row.converted++;
      if (suppressedAt && inWindow(suppressedAt)) row.bounced++;
      if ((send.optedOutAt && inWindow(send.optedOutAt)) || (await this.#people.marketingHistory(send.userId)).some((e) => e.choice === 'no' && e.source === 'unsubscribe' && inWindow(e.at))) row.optedOut++;
      if (send.sentAt > row.lastSentAt) row.lastSentAt = send.sentAt;
      rows.set(key, row);
    }
    return [...rows.values()].sort((a, b) => b.lastSentAt.getTime() - a.lastSentAt.getTime() || a.mail.localeCompare(b.mail) || b.campaign.localeCompare(a.campaign));
  };

  sentFeatures: MailMeasurementRepository['sentFeatures'] = async (userId, mail) => [...new Set([...this.#sends.values()].filter((s) => s.userId === userId && s.mail === mail).flatMap((s) => (s.feature ? [s.feature] : [])))].sort();

  prune: MailMeasurementRepository['prune'] = async (before) => this.#drop((s) => s.sentAt < before);

  /** MUT-333 purge: the person's sends go, and the clicks on them. */
  forgetPerson(userId: string): void {
    this.#drop((s) => s.userId === userId);
  }

  #drop(which: (send: MailSendRecord) => boolean): number {
    const gone = [...this.#sends.values()].filter(which);
    for (const send of gone) this.#sends.delete(send.id);
    for (const [key, click] of this.#clicks) if (!this.#sends.has(click.sendId)) this.#clicks.delete(key);
    return gone.length;
  }
}
