import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { FakeIntersectionObserver, installFakeIntersectionObserver } from '../../../test/intersectionObserver';
import { IssuedActionBar } from '../IssuedActionBar';

/** MUT-1590: the bar: one main button, the Actions menu (danger last), the compact chip once the status line is out of view. */
function renderBar(over: Partial<Parameters<typeof IssuedActionBar>[0]> = {}) {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  const status = document.createElement('p');
  document.body.append(status);
  const statusRef = createRef<HTMLElement>() as { current: HTMLElement | null };
  statusRef.current = status;
  const onMain = vi.fn();
  const onPrint = vi.fn();
  const onCancel = vi.fn();
  render(
    <HostedLanguageProvider>
      <IssuedActionBar
        main={{ label: 'Record payment', onSelect: onMain }}
        actions={[{ label: 'Print', onSelect: onPrint }, { label: 'Cancel payment request…', onSelect: onCancel, tone: 'danger' }]}
        statusRef={statusRef}
        chip={{ label: 'Unpaid', tone: 'unpaid' }}
        owed="$1,250.00"
        {...over}
      />
    </HostedLanguageProvider>,
  );
  return { status, onMain, onPrint, onCancel };
}

beforeEach(() => installFakeIntersectionObserver());
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('IssuedActionBar', () => {
  it('has one main button; the menu holds the rest, danger last, and choosing closes it and acts', async () => {
    const { onMain, onPrint } = renderBar();
    await userEvent.click(screen.getByTestId('issued-main-action'));
    expect(onMain).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Actions' }));
    const items = within(screen.getByRole('menu')).getAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual(['Print', 'Cancel payment request…']);
    expect(items[1]).toHaveClass('hp-menu-item-danger');
    expect(screen.getByRole('menu')).toHaveClass('hp-menu-up');
    await userEvent.click(items[0]!);
    expect(onPrint).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('moves between items with the arrow keys and closes on Escape', async () => {
    renderBar();
    await userEvent.click(screen.getByRole('button', { name: 'Actions' }));
    expect(screen.getByRole('menuitem', { name: 'Print' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Cancel payment request…' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('shows the compact chip and amount only once the status line has scrolled out of view', () => {
    const { status } = renderBar();
    expect(screen.queryByTestId('issued-bar-chip')).toBeNull();
    FakeIntersectionObserver.reportFor(status, false);
    expect(screen.getByTestId('issued-bar-chip')).toHaveTextContent('Unpaid');
    expect(screen.getByTestId('issued-bar-chip')).toHaveTextContent('$1,250.00');
    expect(screen.getByTestId('issued-bar')).toHaveClass('hp-issued-bar--scrolled');
    FakeIntersectionObserver.reportFor(status, true);
    expect(screen.queryByTestId('issued-bar-chip')).toBeNull();
  });

  it('a disabled main button (offline) does not act', async () => {
    const { onMain } = renderBar({ main: { label: 'Download', onSelect: vi.fn(), disabled: true } });
    await userEvent.click(screen.getByTestId('issued-main-action'));
    expect(onMain).not.toHaveBeenCalled();
    expect(screen.getByTestId('issued-main-action')).toBeDisabled();
  });
});
