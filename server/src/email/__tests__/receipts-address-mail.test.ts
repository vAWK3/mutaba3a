import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import type { SubscriptionChange } from '../../billing/stripe/sync.js';
import { receiptsAddressMailFor, sendReceiptsAddressMail } from '../receipts-address-mail.js';
import { renderMail } from '../templates/index.js';
import type { Mailer, SendInput, MailTemplateId } from '../ports.js';

/** MUT-1144 (copy deck §9.6): the receipts address in the upgrade-confirmed mail; MUT-2075: a paid trial's start sends none of its own. */

const change = (over: Partial<SubscriptionChange> = {}): SubscriptionChange => ({ subscriptionId: 'sub_1', outcome: 'created', status: 'trialing', tier: 'SOLO', fromWebhook: true, upgraded: false, ...over });

describe('which mail a subscription change calls for', () => {
  it('a new paying subscription and an applied upgrade are the confirmation; a new paid trial sends no mail here (MUT-2075)', () => {
    expect(receiptsAddressMailFor(change())).toBeNull();
    expect(receiptsAddressMailFor(change({ status: 'active' }))).toBe('upgrade-confirmed');
    expect(receiptsAddressMailFor(change({ outcome: 'changed', status: 'active', tier: 'BUSINESS', upgraded: true }))).toBe('upgrade-confirmed');
  });

  it('nothing for a plain change, a downgrade, a reconcile, a lapsed status or a tier without receipts by email', () => {
    expect(receiptsAddressMailFor(change({ outcome: 'changed', status: 'active', upgraded: false }))).toBeNull();
    expect(receiptsAddressMailFor(change({ fromWebhook: false }))).toBeNull();
    expect(receiptsAddressMailFor(change({ status: 'incomplete' }))).toBeNull();
    expect(receiptsAddressMailFor(change({ tier: 'FREELANCER' }))).toBeNull();
  });
});

function setup(on = true) {
  const sent: SendInput<MailTemplateId>[] = [];
  const mailer: Mailer = { kind: 'memory' as never, send: vi.fn(async (input) => (sent.push(input as SendInput<MailTemplateId>), { status: 'sent' as const, id: 'm1' })) };
  const store = { users: { getById: vi.fn(async (id: string) => (id === 'u1' ? { id, email: 'basel@studio.example', locale: 'ar' } : null)) } };
  return { sent, deps: { on, store: store as never, mailer, logger: pino({ level: 'silent' }) } };
}

describe('sendReceiptsAddressMail', () => {
  it('sends to the payer, in their language, once per subscription and tier', async () => {
    const { sent, deps } = setup();
    await sendReceiptsAddressMail(deps, 'u1', change({ status: 'active' }));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: 'basel@studio.example', locale: 'ar', template: 'upgrade-confirmed', vars: { address: 'receipts@mtb3a.cloud' }, idempotencyKey: 'upgrade-confirmed:u1:sub_1:solo' });
  });

  it('a new paid trial sends no mail from here: the one welcome carries it (MUT-2075)', async () => {
    const { sent, deps } = setup();
    await sendReceiptsAddressMail(deps, 'u1', change());
    expect(sent).toHaveLength(0);
  });

  it('sends nothing while EMAIL_RECEIPTS is off, for an unknown payer, or when no mail is called for', async () => {
    const off = setup(false);
    await sendReceiptsAddressMail(off.deps, 'u1', change({ status: 'active' }));
    const on = setup();
    await sendReceiptsAddressMail(on.deps, 'nobody', change({ status: 'active' }));
    await sendReceiptsAddressMail(on.deps, 'u1', change({ fromWebhook: false }));
    expect(off.sent).toHaveLength(0);
    expect(on.sent).toHaveLength(0);
  });
});

describe('the confirmation mail', () => {
  const frame = { artOrigin: 'https://portal.example.test', to: 'basel@studio.example' };
  for (const template of ['upgrade-confirmed'] as const) {
    for (const locale of ['ar', 'en', 'he'] as const) {
      it(`${template} in ${locale}: the address as left-to-right text, the D3 band with its dark file`, () => {
        const mail = renderMail(template, locale, { address: 'receipts@mtb3a.cloud' }, frame);
        expect(mail.text).toContain('receipts@mtb3a.cloud');
        expect(mail.html).toContain('<bdi dir="ltr">receipts@mtb3a.cloud</bdi>');
        const rtl = locale === 'en' ? '' : '-rtl';
        expect(mail.html).toContain(`/mail/v2/mail-band-receipts${rtl}-2x.png`);
        expect(mail.html).toContain(`srcset="https://portal.example.test/mail/v2/mail-band-receipts-dark${rtl}-2x.png"`);
        expect(mail.html).toContain('prefers-color-scheme: dark');
        expect(mail.html).toMatch(/<img src="[^"]*mail-band-receipts[^"]*" alt="[^"]+"/);
      });
    }
  }
});
