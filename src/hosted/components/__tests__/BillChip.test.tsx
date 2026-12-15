import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { BillChip } from '../documentFirst/ExpenseDocumentMark';

/** MUT-1664 (MUT-1650 D17): a neutral Bill chip, only on an expense whose shown document is a bill, in every portal language. */
beforeEach(() => vi.stubEnv('VITE_HEBREW_UI', 'true'));
afterEach(() => {
  vi.unstubAllEnvs();
  localStorage.clear();
});

function renderChip(language: 'en' | 'ar' | 'he', kind: 'BILL' | 'RECEIPT' | null | 'none') {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  const receipt = kind === 'none' ? null : { id: 'r1', kind };
  return render(
    <HostedLanguageProvider>
      <BillChip receipt={receipt} />
    </HostedLanguageProvider>,
  );
}

describe('BillChip', () => {
  it.each([
    ['en', 'Bill'],
    ['ar', 'فاتورة صفقة'],
    ['he', 'חשבונית עסקה'],
  ] as const)('reads the MUT-1421 label in %s', (language, label) => {
    renderChip(language, 'BILL');
    expect(screen.getByTestId('expense-bill-chip')).toHaveTextContent(label);
  });

  it.each(['RECEIPT', null, 'none'] as const)('shows nothing for %s', (kind) => {
    renderChip('en', kind);
    expect(screen.queryByTestId('expense-bill-chip')).toBeNull();
  });
});
