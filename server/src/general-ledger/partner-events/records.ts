import type { IntegrationProvider, PartnerEventType } from '../../repositories/ports.js';
import type { JournalTx } from '../engine.js';
import type { GlEntry } from '../journal.js';
import type { PartnerEventKind } from './types.js';

/** MUT-1290 (ADR-565): one business event from a partner app, and what the books did with it. */
export const PARTNER_EVENT_STATUSES = ['POSTED', 'HELD', 'REVERSED'] as const;
export type PartnerLedgerEventStatus = (typeof PARTNER_EVENT_STATUSES)[number];

export type PartnerCredential = 'service' | 'apiKey' | 'device';

/** What the first call answered; a replay answers the same. */
export interface EventAnswer {
  status: 'posted' | 'held';
  entryNumber: number | null;
  entryDate: string | null;
  /** The mapping keys the event waits for. */
  roles: string[];
}

export interface PartnerLedgerEvent {
  id: string;
  organizationId: string;
  provider: IntegrationProvider;
  /** The app's own id of the event: its Idempotency-Key. */
  eventId: string;
  type: PartnerEventKind;
  schemaVersion: number;
  occurredOn: string;
  currency: string;
  externalId: string;
  label: string | null;
  branchKey: string | null;
  deviceKey: string | null;
  payload: unknown;
  /** Of the whole request: the same event id with another body is refused. */
  fingerprint: string;
  status: PartnerLedgerEventStatus;
  /** The mapping keys it waits for while HELD. */
  heldRoles: string[];
  /** Null while held, and for an event that moved no account. */
  entryId: string | null;
  supersedesId: string | null;
  answer: EventAnswer;
  /** Moves with every status change; the feed's `version`. */
  version: number;
  credential: PartnerCredential;
  /** The API key or device; null for the app's service token. */
  credentialId: string | null;
  receivedAt: Date;
  updatedAt: Date;
}

/** The journal inside one transaction, plus the partner events and their outbox. Both stores implement it. */
export interface PartnerJournalTx extends JournalTx {
  entry(organizationId: string, id: string): Promise<GlEntry | null>;
  event(organizationId: string, provider: IntegrationProvider, eventId: string): Promise<PartnerLedgerEvent | null>;
  eventById(organizationId: string, id: string): Promise<PartnerLedgerEvent | null>;
  /** The event that corrects this one; at most one ever does. */
  successorOf(organizationId: string, id: string): Promise<PartnerLedgerEvent | null>;
  /** Inserted, or replaced by id. */
  saveEvent(event: PartnerLedgerEvent): Promise<void>;
  /** One outbox row for the app that sent the event (ADR-557), in this transaction. */
  announce(event: { organizationId: string; provider: IntegrationProvider; type: Extract<PartnerEventType, `ledger_event.${string}`>; entityId: string; version: number; at: Date }): Promise<void>;
}
