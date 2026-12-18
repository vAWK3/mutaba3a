import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ContactImportSection } from '../ContactImportSection';
import { ListExportSection } from '../ListExportSection';
import { ToastProvider } from '../../Toast';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import type { HostedProfile } from '../../../api/client';

/** MUT-2222: Import from file (pick, match, check, import) and Export (make, hand over, save). */

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const profile = { id: 'org-1' } as HostedProfile;
const wrap = (node: React.ReactNode) =>
  render(
    <HostedLanguageProvider>
      <ToastProvider>{node}</ToastProvider>
    </HostedLanguageProvider>,
  );
const calls = (suffix: string) => fetchMock.mock.calls.filter(([url]) => String(url).endsWith(suffix));

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

describe('ContactImportSection', () => {
  it('uploads, shows the suggested matching, previews, and imports a chosen duplicate', async () => {
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/v1/contact-imports')) return Promise.resolve(json({ importId: 'i1', rowCount: 2, columns: [{ index: 0, header: 'Name', sample: ['Rami'], suggested: 'name' }, { index: 1, header: 'Tel', sample: ['050'], suggested: 'phone' }] }, 201));
      if (url.endsWith('/preview')) return Promise.resolve(json({ rows: [{ rowIndex: 0, outcome: 'create', name: 'Rami' }, { rowIndex: 1, outcome: 'duplicate', name: 'Olive', why: 'name' }], counts: { create: 1, duplicate: 1, duplicate_in_file: 0, invalid: 0 } }));
      return Promise.resolve(json({ importId: 'i1', counts: { created: 2, skipped: 1, merged: 0, refused: 0 }, rows: [], notAdded: { header: ['Name', 'Tel'], rows: [{ rowIndex: 2, result: 'skipped', reason: 'DUPLICATE', cells: ['Olive', '051'] }] } }));
    });
    const user = userEvent.setup();
    wrap(<ContactImportSection profile={profile} />);
    await user.upload(screen.getByTestId('import-file'), new File(['Name,Tel\nRami,050'], 'c.csv', { type: 'text/csv' }));
    expect(await screen.findByTestId('import-column-0')).toHaveValue('name');
    expect(screen.getByTestId('import-column-1')).toHaveValue('phone');
    await user.click(screen.getByTestId('import-preview'));
    expect(await screen.findByTestId('import-counts')).toHaveTextContent('1 new · 1 already there');
    expect(screen.getByTestId('import-commit')).toHaveTextContent('Import 1');
    await user.selectOptions(screen.getByTestId('import-decision-1'), 'create');
    expect(screen.getByTestId('import-commit')).toHaveTextContent('Import 2');
    await user.click(screen.getByTestId('import-commit'));
    expect(await screen.findByTestId('import-download-not-added')).toHaveTextContent('Download the rows not added');
    expect(await screen.findByTestId('import-result')).toHaveTextContent('2 created');
    const body = JSON.parse(String((calls('/commit')[0]![1] as RequestInit).body));
    expect(body).toEqual({ mapping: { name: 0, phone: 1 }, decisions: { '1': 'create' } });
  });

  it('holds Check until the name column is chosen', async () => {
    fetchMock.mockResolvedValue(json({ importId: 'i1', rowCount: 1, columns: [{ index: 0, header: 'X', sample: [], suggested: null }] }, 201));
    const user = userEvent.setup();
    wrap(<ContactImportSection profile={profile} />);
    await user.upload(screen.getByTestId('import-file'), new File(['X\n1'], 'c.csv', { type: 'text/csv' }));
    expect(await screen.findByTestId('import-preview')).toBeDisabled();
    await user.selectOptions(screen.getByTestId('import-column-0'), 'name');
    expect(screen.getByTestId('import-preview')).toBeEnabled();
  });
});

describe('ListExportSection', () => {
  it('makes the file for the chosen list and format, then saves what the stream hands over', async () => {
    fetchMock.mockImplementation((input: RequestInfo | URL) => (String(input).endsWith('/stream') ? Promise.resolve(new Response('a,b', { status: 200 })) : Promise.resolve(json({ ticket: 't1', expiresAt: '2026-12-18T10:00:00.000Z', rows: 3, filename: 'customers.csv' }))));
    const user = userEvent.setup();
    wrap(<ListExportSection profile={profile} />);
    await user.click(screen.getByTestId('export-list-customers'));
    await user.click(screen.getByTestId('export-format-csv'));
    await user.click(screen.getByTestId('export-run'));
    await waitFor(() => expect(calls('/stream')).toHaveLength(1));
    expect(JSON.parse(String((calls('/v1/list-exports')[0]![1] as RequestInit).body))).toMatchObject({ list: 'customers', format: 'csv', language: 'en' });
    expect(JSON.parse(String((calls('/stream')[0]![1] as RequestInit).body))).toEqual({ ticket: 't1' });
    expect(await screen.findByText('3 rows exported')).toBeInTheDocument();
  });

  it('says so when the list is too large', async () => {
    fetchMock.mockResolvedValue(json({ error: { code: 'VALIDATION_FAILED', message: 'x', details: { reason: 'EXPORT_TOO_LARGE' } } }, 422));
    const user = userEvent.setup();
    wrap(<ListExportSection profile={profile} />);
    await user.click(screen.getByTestId('export-run'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many rows');
  });
});
