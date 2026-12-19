import { trackPortal } from './portalAnalytics';

/**
 * MUT-2277 (contract 2.205.0, epic MUT-2274): `pay_methods_changed` once per saved change of the ways customers see:
 * the business's set, one customer's choice, or this send's ticks. Counts and a flag only; never an account number, a
 * link, a payee or a customer.
 */
export type PayMethodsScope = 'business' | 'customer' | 'request';

export function trackPayMethodsChanged(properties: { scope: PayMethodsScope; count: number; hasBank: boolean }): void {
  void trackPortal('pay_methods_changed', { scope: properties.scope, count: properties.count, has_bank: properties.hasBank });
}
