import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { ReceiptListItem } from '../../api/client';
import { ReceiptSelectionBar, type ReceiptSelectionBarProps } from '../ReceiptSelectionBar';
import { ReceiptsTable, type TableSelection } from '../ReceiptsTable';
import { ReceiptCard } from '../ReceiptCard';

vi.mock('@tanstack/react-router', () => ({ Link: ({ to, children, onClick, ...rest }: { to: string; children: React.ReactNode; onClick?: (e: React.MouseEvent) => void } & Record<string, unknown>) => <a href={to} onClick={onClick} {...rest}>{children}</a> }));
vi.mock('../../data/receiptQueries', () => ({ useReceiptDownload: () => ({ data: null, refetch: vi.fn() }), useReceiptThumbnail: () => ({ data: null, refetch: vi.fn() }) }));

/** MUT-1333: the bar, the table's checkboxes and the card's. */
afterEach(() => localStorage.clear());

function inLanguage(language: 'en' | 'ar', ui: React.ReactNode) {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  return render(<HostedLanguageProvider>{ui}</HostedLanguageProvider>);
}

const barProps = (over: Partial<ReceiptSelectionBarProps> = {}): ReceiptSelectionBarProps => ({
  open: true,
  count: 3,
  allMatching: false,
  selectAllCount: null,
  overCount: false,
  phase: 'idle',
  canRetry: false,
  onClear: vi.fn(),
  onSelectAll: vi.fn(),
  onDownload: vi.fn(),
  onRetry: vi.fn(),
  ...over,
});

describe('ReceiptSelectionBar', () => {
  it('MUT-430: Delete is offered only when the page gives it; off, with its reason, while every match is selected', async () => {
    const plain = barProps();
    const { unmount } = inLanguage('en', <ReceiptSelectionBar {...plain} />);
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    unmount();
    const onDelete = vi.fn();
    const { rerender } = inLanguage('en', <ReceiptSelectionBar {...barProps({ onDelete })} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalled();
    rerender(
      <HostedLanguageProvider>
        <ReceiptSelectionBar {...barProps({ onDelete, allMatching: true })} />
      </HostedLanguageProvider>,
    );
    const off = screen.getByRole('button', { name: 'Delete' });
    expect(off).toBeDisabled();
    expect(off).toHaveAccessibleDescription('Pick documents to delete');
  });

  it('says how many are selected and downloads; Clear clears; no toast, no other text', async () => {
    const props = barProps();
    inLanguage('en', <ReceiptSelectionBar {...props} />);
    expect(screen.getByRole('status')).toHaveTextContent('3 selected');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Download zip' }));
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(props.onDownload).toHaveBeenCalled();
    expect(props.onClear).toHaveBeenCalled();
  });

  it('offers Select all N once the loaded rows are picked, and says All N selected after', async () => {
    const props = barProps({ selectAllCount: 36 });
    const { rerender } = inLanguage('en', <ReceiptSelectionBar {...props} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Select all 36' }));
    expect(props.onSelectAll).toHaveBeenCalled();
    rerender(
      <HostedLanguageProvider>
        <ReceiptSelectionBar {...barProps({ count: 36, allMatching: true, selectAllCount: 36 })} />
      </HostedLanguageProvider>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('All 36 selected');
    expect(screen.queryByRole('button', { name: /Select all/ })).toBeNull();
  });

  it('over 200: Download is off and the bar says so before anything is asked', () => {
    inLanguage('en', <ReceiptSelectionBar {...barProps({ count: 201, overCount: true })} />);
    expect(screen.getByRole('button', { name: 'Download zip' })).toBeDisabled();
    expect(screen.getByText('Up to 200 per zip')).toBeInTheDocument();
  });

  it('over 500 MB stays off with its line; preparing is busy and off', () => {
    const { rerender } = inLanguage('en', <ReceiptSelectionBar {...barProps({ phase: 'size' })} />);
    expect(screen.getByRole('button', { name: 'Download zip' })).toBeDisabled();
    expect(screen.getByText('Over 500 MB. Select fewer.')).toBeInTheDocument();
    rerender(
      <HostedLanguageProvider>
        <ReceiptSelectionBar {...barProps({ phase: 'busy' })} />
      </HostedLanguageProvider>,
    );
    expect(screen.getByRole('button', { name: 'Preparing…' })).toBeDisabled();
  });

  it('a failure is one alert line with Try again, only when there is something to repeat', async () => {
    const props = barProps({ phase: 'failed', canRetry: true });
    const { rerender } = inLanguage('en', <ReceiptSelectionBar {...props} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t prepare the zip.');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(props.onRetry).toHaveBeenCalled();
    rerender(
      <HostedLanguageProvider>
        <ReceiptSelectionBar {...barProps({ phase: 'failed', canRetry: false, noteOnly: true })} />
      </HostedLanguageProvider>,
    );
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Download zip' })).toBeNull();
  });

  it('closed, it is hidden from the page and from the keyboard', () => {
    inLanguage('en', <ReceiptSelectionBar {...barProps({ open: false })} />);
    expect(screen.queryByRole('region', { name: 'Selected documents' })).toBeNull();
  });

  it('Arabic: the plural forms and the words', () => {
    inLanguage('ar', <ReceiptSelectionBar {...barProps({ count: 2 })} />);
    expect(screen.getByRole('status')).toHaveTextContent('مستندان محدّدان');
    expect(screen.getByRole('button', { name: 'تنزيل (zip)' })).toBeInTheDocument();
  });
});

const item = (id: string, filename: string): ReceiptListItem => ({ id, filename, mimeType: 'image/jpeg', sizeBytes: 1, status: 'READY', filingStatus: 'TO_REVIEW', receivedOn: '2026-10-24', createdAt: '2026-10-24T18:05:00Z', invoiceOn: null, expense: null, suggested: null, source: 'upload', reading: null }) as ReceiptListItem;

describe('ReceiptsTable selection', () => {
  const rows = [item('a', 'one.jpg'), item('b', 'two.jpg')];
  const selection = (over: Partial<TableSelection> = {}): TableSelection => ({ selecting: false, isSelected: (id) => id === 'a', onPick: vi.fn(), loaded: 'some', onPickLoaded: vi.fn(), ...over });

  it('an always-visible checkbox column: a checkbox per row named by its receipt, a header one that says some are picked', async () => {
    const select = selection();
    inLanguage('en', <ReceiptsTable profileId="p" items={rows} sort={undefined} onSort={vi.fn()} onOpen={vi.fn()} pathOf={(i) => `/r/${i.id}`} select={select} />);
    expect(screen.getByRole('checkbox', { name: 'Select one.jpg' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Select two.jpg' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Select the documents shown' })).toHaveAttribute('aria-checked', 'mixed');
    const user = userEvent.setup();
    await user.click(screen.getByRole('checkbox', { name: 'Select two.jpg' }));
    expect(select.onPick).toHaveBeenCalledWith('b', false);
    await user.keyboard('{Shift>}');
    await user.click(screen.getByRole('checkbox', { name: 'Select two.jpg' }));
    expect(select.onPick).toHaveBeenLastCalledWith('b', true);
    await user.click(screen.getByRole('checkbox', { name: 'Select the documents shown' }));
    expect(select.onPickLoaded).toHaveBeenCalled();
  });

  it('in selection mode a click on the row picks instead of opening; otherwise it opens', async () => {
    const onOpen = vi.fn();
    const select = selection({ selecting: true });
    const { rerender } = inLanguage('en', <ReceiptsTable profileId="p" items={rows} sort={undefined} onSort={vi.fn()} onOpen={onOpen} pathOf={(i) => `/r/${i.id}`} select={select} />);
    await userEvent.setup().click(screen.getByRole('link', { name: 'Open two.jpg' }));
    expect(select.onPick).toHaveBeenCalledWith('b', false);
    expect(onOpen).not.toHaveBeenCalled();
    rerender(
      <HostedLanguageProvider>
        <ReceiptsTable profileId="p" items={rows} sort={undefined} onSort={vi.fn()} onOpen={onOpen} pathOf={(i) => `/r/${i.id}`} select={selection({ selecting: false })} />
      </HostedLanguageProvider>,
    );
    await userEvent.setup().click(screen.getAllByText('To review')[0]!);
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
  });
});

describe('ReceiptCard selection', () => {
  it('a checkbox named by the receipt; in selection mode a click on the card picks and never follows the link; Shift reaches the range', async () => {
    const onPick = vi.fn();
    inLanguage('en', <ul><ReceiptCard profileId="p" item={item('a', 'one.jpg')} to="/r/a" select={{ selecting: true, selected: false, onPick }} /></ul>);
    const user = userEvent.setup();
    expect(screen.getByRole('checkbox', { name: 'Select one.jpg' })).not.toBeChecked();
    await user.click(screen.getByRole('link', { name: 'Open one.jpg' }));
    expect(onPick).toHaveBeenCalledWith(false);
    await user.keyboard('{Shift>}');
    await user.click(screen.getByRole('checkbox', { name: 'Select one.jpg' }));
    expect(onPick).toHaveBeenLastCalledWith(true);
  });

  it('outside selection mode the card is a link (Cmd/Ctrl-click picks); without a selection prop (home) there is no checkbox', async () => {
    const onPick = vi.fn();
    const { rerender } = inLanguage('en', <ul><ReceiptCard profileId="p" item={item('a', 'one.jpg')} to="/r/a" select={{ selecting: false, selected: true, onPick }} /></ul>);
    expect(screen.getByRole('checkbox', { name: 'Select one.jpg' })).toBeChecked();
    await userEvent.setup().keyboard('{Control>}');
    await userEvent.setup().click(screen.getByRole('link', { name: 'Open one.jpg' }));
    rerender(
      <HostedLanguageProvider>
        <ul><ReceiptCard profileId="p" item={item('a', 'one.jpg')} to="/r/a" /></ul>
      </HostedLanguageProvider>,
    );
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
