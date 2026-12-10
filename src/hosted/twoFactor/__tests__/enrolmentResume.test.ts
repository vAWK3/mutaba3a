import { beforeEach, describe, expect, it } from 'vitest';
import { dropEnrolment, ENROLMENT_RESUME_WINDOW_MS, keepEnrolment, keptEnrolment } from '../enrolmentResume';

/** MUT-710: a setup step is kept for ten minutes after the page was left (MUT-1627), for the same person, while the server's enrolment is live. */

const NOW = Date.parse('2026-11-28T10:00:00.000Z');
const ENROLMENT = {
  enrolmentToken: 'enrol-1',
  method: 'totp' as const,
  expiresAt: '2026-11-28T10:10:00.000Z',
  secret: 'JBSWY3DPEHPK3PXP7QMR',
  qrSvg: '<svg xmlns="http://www.w3.org/2000/svg"/>',
  emailCodeRequired: false,
};

describe('kept two-step setup (MUT-710)', () => {
  beforeEach(() => sessionStorage.clear());

  it('restores the step for the same person within ten minutes', () => {
    keepEnrolment('user-1', ENROLMENT, NOW);
    expect(keptEnrolment('user-1', NOW + ENROLMENT_RESUME_WINDOW_MS - 1)).toEqual(ENROLMENT);
  });

  it('is not restored after ten minutes', () => {
    keepEnrolment('user-1', ENROLMENT, NOW);
    expect(keptEnrolment('user-1', NOW + ENROLMENT_RESUME_WINDOW_MS)).toBeNull();
    expect(sessionStorage.getItem('mtb3a.twoFactor.enrolment')).toBeNull();
  });

  it('is measured from the last time the page was left', () => {
    keepEnrolment('user-1', ENROLMENT, NOW);
    keepEnrolment('user-1', ENROLMENT, NOW + 5 * 60_000);
    expect(keptEnrolment('user-1', NOW + 6 * 60_000)).toEqual(ENROLMENT);
  });

  it('is not restored for another person, and is dropped', () => {
    keepEnrolment('user-1', ENROLMENT, NOW);
    expect(keptEnrolment('user-2', NOW)).toBeNull();
    expect(keptEnrolment('user-1', NOW)).toBeNull();
  });

  it('is not restored once the server’s enrolment has expired', () => {
    keepEnrolment('user-1', ENROLMENT, NOW);
    expect(keptEnrolment('user-1', Date.parse(ENROLMENT.expiresAt))).toBeNull();
  });

  it('is cleared by dropEnrolment', () => {
    keepEnrolment('user-1', ENROLMENT, NOW);
    dropEnrolment();
    expect(keptEnrolment('user-1', NOW)).toBeNull();
  });

  it('ignores a malformed stored value', () => {
    sessionStorage.setItem('mtb3a.twoFactor.enrolment', '{"userId":"user-1"}');
    expect(keptEnrolment('user-1', NOW)).toBeNull();
    sessionStorage.setItem('mtb3a.twoFactor.enrolment', 'not json');
    expect(keptEnrolment('user-1', NOW)).toBeNull();
  });
});
