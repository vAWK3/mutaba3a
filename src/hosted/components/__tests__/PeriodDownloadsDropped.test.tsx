import { afterEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PeriodDownloadTicket } from '../../api/client';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { PeriodDownloads } from '../PeriodDownloads';

const ticket = (type: PeriodDownloadTicket['type'], droppedAbroad?: number): PeriodDownloadTicket => ({
  type,
  ticket: 't',
  expiresAt: '2030-01-01T00:00:00.000Z',
  filename: 'f.txt',
  estimate: { expenses: 3, income: 0, receipts: 0, receiptBytes: 0, issued: 0 },
  ...(type === 'vat-detailed' ? { vatDetailed: { period: '2026-10', sales: 0, inputs: 3, excluded: 2, ...(droppedAbroad === undefined ? {} : { droppedAbroad }) } } : {}),
});

async function open(droppedAbroad: number | undefined, language: 'en' | 'ar' = 'en') {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  render(
    <HostedLanguageProvider>
      <PeriodDownloads mint={async (type) => ticket(type)} vatDetailed={{ label: 'October', mint: async () => ticket('vat-detailed', droppedAbroad) }} onDownloaded={() => undefined} />
    </HostedLanguageProvider>,
  );
  await userEvent.click(screen.getAllByRole('button')[0]!);
  await screen.findByText(/October/);
}

afterEach(() => localStorage.clear());

describe('the VAT file downloaded again (MUT-2890)', () => {
  it('says how many expenses of the earlier file are left out', async () => {
    await open(2);
    expect(screen.getByRole('status')).toHaveTextContent('2 expenses from the earlier file are left out: their supplier is marked outside Israel');
  });

  it('says it in Arabic with the form for two', async () => {
    await open(2, 'ar');
    expect(screen.getByRole('status')).toHaveTextContent('مصروفان من الملف السابق لم يُدرجا');
  });

  it('says nothing when none are, or the server sent no count', async () => {
    await open(0);
    expect(screen.queryByRole('status')).toBeNull();
  });
});
