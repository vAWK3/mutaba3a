import type { PushDelivery, PushOutcome, PushSender, PushSendResult } from './ports.js';

/**
 * Tests and local runs: records what would have been sent. `outcomeFor` decides each answer (default `sent`): a bare
 * outcome, or the outcome with an error code (MUT-1251).
 */
export class FakePushSender implements PushSender {
  readonly deliveries: PushDelivery[] = [];
  constructor(private readonly outcomeFor: (delivery: PushDelivery) => PushOutcome | PushSendResult = () => 'sent') {}

  async send(delivery: PushDelivery): Promise<PushSendResult> {
    this.deliveries.push(delivery);
    const answer = this.outcomeFor(delivery);
    return typeof answer === 'string' ? { outcome: answer } : answer;
  }
}
