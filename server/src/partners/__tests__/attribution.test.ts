import { describe, expect, it } from 'vitest';
import { attributeAtCreation, PARTNER_POLICY } from '../attribution.js';

const AT = new Date('2026-12-02T10:00:00Z');
const attr = (partnerEmail: string, newEmail: string) => attributeAtCreation({ partnerEmail, newEmail, at: AT });

describe('MUT-580 attributeAtCreation (AC4)', () => {
  it('a stranger is SIGNED_UP, with 90 days to pay', () => {
    const a = attr('rana@saleh-cpa.ps', 'samer@cafe-nour.ps');
    expect(a).toMatchObject({ status: 'SIGNED_UP', voidReason: null });
    expect(a.expiresAt.getTime() - AT.getTime()).toBe(PARTNER_POLICY.windowDays * 86_400_000);
  });

  it('the partner’s own mailbox, with or without a +tag, is VOID SELF', () => {
    expect(attr('rana@gmail.com', 'rana+shop@gmail.com')).toMatchObject({ status: 'VOID', voidReason: 'SELF' });
    expect(attr('rana+a@saleh-cpa.ps', 'rana@saleh-cpa.ps')).toMatchObject({ status: 'VOID', voidReason: 'SELF' });
  });

  it('a colleague on the partner’s business domain is VOID COLLEAGUE', () => {
    expect(attr('rana@saleh-cpa.ps', 'omar@saleh-cpa.ps')).toMatchObject({ status: 'VOID', voidReason: 'COLLEAGUE' });
  });

  it('two webmail users are not colleagues, nor is a subdomain', () => {
    expect(attr('rana@gmail.com', 'samer@gmail.com')).toMatchObject({ status: 'SIGNED_UP' });
    expect(attr('rana@saleh-cpa.ps', 'omar@mail.saleh-cpa.ps')).toMatchObject({ status: 'SIGNED_UP' });
  });
});
