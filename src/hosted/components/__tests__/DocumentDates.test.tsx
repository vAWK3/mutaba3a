import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { billRow, expenseRow } from '../../pages/expenses/expenseDocumentRows';
import { bill } from '../../pages/__tests__/billFixtures';
import { ExpenseDocumentRow } from '../../pages/views/ExpenseDocumentRow';
import { incomeNarrowDue } from '../../pages/views/incomeDocumentRows';
import type { ExpenseListItem } from '../../api/client';
import { AddedLine } from '../AddedLine';

/** MUT-1793: which dates a row and a detail show. */
const ZONE = 'Asia/Jerusalem';
const receipt = expenseRow({ id: 'x1', occurredOn: '2026-12-01', amount: '10.00', currency: 'ILS', title: 'Toner', vendor: 'Al-Quds', firstReceipt: null } as unknown as ExpenseListItem);
const unpaid = billRow(bill({ issueDate: '2026-11-02', dueDate: '2026-12-02' }));
const paid = billRow(bill({ issueDate: '2026-11-02', dueDate: '2026-12-02', paymentState: 'SETTLED' }));

function inLanguage(language: 'en' | 'ar', node: React.ReactNode) {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  return render(<HostedLanguageProvider>{node}</HostedLanguageProvider>);
}

beforeEach(() => localStorage.clear());

describe('a row’s dates', () => {
  it('a bill has its own date and a due date, a receipt no due date', () => {
    expect(unpaid).toMatchObject({ date: '2026-11-02', due: '2026-12-02' });
    expect(receipt).toMatchObject({ date: '2026-12-01', due: null });
  });

  it.each([
    ['an unpaid bill says when it is due', unpaid, /^Due Dec 2, 2026$/],
    ['a paid bill says its own date', paid, /^Nov 2, 2026$/],
    ['a receipt says its receipt date', receipt, /^Dec 1, 2026$/],
  ])('narrow: %s', (_name, row, text) => {
    const { container } = inLanguage('en', <ul><ExpenseDocumentRow row={row} showVat={false} showAllocation={false} onOpen={() => {}} /></ul>);
    expect(container.querySelector('.hp-doc-narrow-date')).toHaveTextContent(text);
  });

  it('in Arabic the due date reads with its own words, in the portal’s Arabic date', () => {
    const { container } = inLanguage('ar', <ul><ExpenseDocumentRow row={unpaid} showVat={false} showAllocation={false} onOpen={() => {}} /></ul>);
    expect(container.querySelector('.hp-doc-narrow-date')).toHaveTextContent(/^موعد الدفع .*02.*12.*2026/);
  });

  it('income: only what is still to collect leads with its due date', () => {
    expect(incomeNarrowDue({ word: 'UNPAID', due: '2026-12-02' })).toBe('2026-12-02');
    expect(incomeNarrowDue({ word: 'PARTLY_PAID', due: '2026-12-02' })).toBe('2026-12-02');
    expect(incomeNarrowDue({ word: 'PAID', due: '2026-12-02' })).toBeNull();
    expect(incomeNarrowDue({ word: 'UNPAID', due: null })).toBeNull();
  });
});

describe('Added', () => {
  it('shows the day in the profile’s time zone when it is not the document’s day', () => {
    inLanguage('en', <AddedLine at="2026-12-01T22:30:00Z" date="2026-12-01" timeZone={ZONE} />);
    expect(screen.getByTestId('added-line')).toHaveTextContent('Added Dec 2, 2026');
  });

  it('is left out on the same day, and with no time at all', () => {
    inLanguage('en', <><AddedLine at="2026-11-30T22:30:00Z" date="2026-12-01" timeZone={ZONE} /><AddedLine at={null} date="2026-12-01" timeZone={ZONE} /></>);
    expect(screen.queryByTestId('added-line')).toBeNull();
  });
});
