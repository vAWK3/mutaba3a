import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { I18nProvider, useT, type Dictionary } from '../../../lib/i18n/core';
import type { Language } from '../../../lib/i18n/types';
import type { Me } from '../../api/client';
import { MeProvider } from '../../session/me';
import { BusinessTermsOverlay } from '../BusinessTerms';
import en from '../en.json';
import ar from '../ar.json';
import he from '../he.json';

/** MUT-2035 (ADR-567): business profiles read the amount state as To collect / Collected / To pay; everything else reads as before. */

const meWith = (features: string[]) => ({ user: { features } }) as unknown as Me;

function Words() {
  const t = useT();
  return (
    <ul>
      <li data-testid="owed">{t('hosted.receivables.title')}</li>
      <li data-testid="received">{t('hosted.payments.columns.received')}</li>
      <li data-testid="bill">{t('hosted.bills.state.UNPAID')}</li>
      <li data-testid="plain">{t('common.save')}</li>
    </ul>
  );
}

function mount(language: Language, features: string[], business: boolean) {
  render(
    <I18nProvider translations={{ en, ar, he } as Record<Language, Dictionary>} language={language} setLanguage={() => {}}>
      <MeProvider me={meWith(features)}>
        <BusinessTermsOverlay profile={{ business }}>
          <Words />
        </BusinessTermsOverlay>
      </MeProvider>
    </I18nProvider>,
  );
}

const words = () => ['owed', 'received', 'bill', 'plain'].map((id) => screen.getByTestId(id).textContent);

describe('BusinessTermsOverlay', () => {
  afterEach(cleanup);

  it('a business profile with the flag reads To collect, Collected on and To pay', () => {
    mount('en', ['business_terms'], true);
    expect(words()).toEqual(['To collect', 'Collected on', 'To pay', 'Save']);
  });

  it('reads the Arabic and Hebrew words of the glossary', () => {
    mount('ar', ['business_terms'], true);
    expect(words().slice(0, 3)).toEqual(['للتحصيل', 'تاريخ التحصيل', 'للدفع']);
    cleanup();
    mount('he', ['business_terms'], true);
    expect(words().slice(0, 3)).toEqual(['לגבייה', 'תאריך התשלום', 'לתשלום']);
  });

  it('a personal profile keeps today\'s words', () => {
    mount('en', ['business_terms'], false);
    expect(words()).toEqual(['Owed', 'Received', 'Unpaid', 'Save']);
  });

  it('a business profile without the flag keeps today\'s words', () => {
    mount('en', [], true);
    expect(words()).toEqual(['Owed', 'Received', 'Unpaid', 'Save']);
  });
});
