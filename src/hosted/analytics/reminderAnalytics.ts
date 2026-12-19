import { trackPortal } from './portalAnalytics';
import type { ReminderChannel, ReminderPlace } from '../data/reminderRules';

/**
 * MUT-2212 (contract 2.204.0, epic MUT-2005): `customer_reminder_sent` once per recorded reminder: where Remind was pressed,
 * the channel, and whether the customer had been reminded in this currency before. Never the customer, the number, the
 * text or an amount. `place`, not `surface`: `surface` is the shared portal/ios/android property.
 */
export function trackReminderSent(properties: { place: ReminderPlace; channel: ReminderChannel; isRepeat: boolean; hasPayMethods?: boolean }): void {
  void trackPortal('customer_reminder_sent', { place: properties.place, channel: properties.channel, is_repeat: properties.isRepeat, ...(properties.hasPayMethods === undefined ? {} : { has_pay_methods: properties.hasPayMethods }) });
}
