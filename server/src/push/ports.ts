import type { PushPlatform } from '../repositories/ports.js';

/**
 * MUT-780 (ADR-350): what a push is, and the one thing that delivers it. The production sender is FCM's
 * (push/fcm-sender.ts); tests use the fake. A direct APNs sender would implement the same interface.
 */
/**
 * MUT-981: `accountant_message` = a new message from the person's accountant (the deck line only, never its text or a name).
 * MUT-1215 (ADR-440): `pilot_end` = the pilot ends in N days (7 or 1 day stage); `data.stage` says which; a tap opens Billing.
 * MUT-1251: `test` = the operator's test push (`push:test`), one fixed line.
 */
export type PushKind = 'unclaimed_digest' | 'daily_checkin' | 'accountant_message' | 'pilot_end' | 'test';

/** What a feature asks for; the words are chosen per person's locale by push/messages.ts. */
export interface PushRequest {
  kind: PushKind;
  /** Numbers the copy uses; never a name or an address. */
  vars: Readonly<Record<string, number>>;
  /** Handed to the app on a tap. Strings only (FCM data). `kind` is added by the service. */
  data: Readonly<Record<string, string>>;
}

export interface PushDelivery {
  platform: PushPlatform;
  token: string;
  title: string;
  body: string;
  data: Readonly<Record<string, string>>;
}

/** `invalid_token`: the platform says this token is gone for good (uninstalled, rotated): drop it. */
export type PushOutcome = 'sent' | 'invalid_token' | 'failed';

/**
 * MUT-1251: the outcome and, when it was not sent, the platform's own error code (FCM's `errorCode` or `status`, e.g.
 * `UNREGISTERED`, `PERMISSION_DENIED`; `HTTP_<status>` when the answer named none). Never carries the token.
 */
export interface PushSendResult {
  outcome: PushOutcome;
  errorCode?: string;
}

export interface PushSender {
  send(delivery: PushDelivery): Promise<PushSendResult>;
}
