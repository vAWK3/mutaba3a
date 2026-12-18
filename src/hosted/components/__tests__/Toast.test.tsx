import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider, useToast } from '../Toast';

function Trigger({ tone }: { tone?: 'error' | 'info' }) {
  const show = useToast();
  return (
    <button type="button" onClick={() => (tone ? show('Saved · ₪500.00 owed by Nour Studio', { tone }) : show('Could not sign out'))}>
      go
    </button>
  );
}

describe('Toast (MUT-133)', () => {
  it('renders the polite live region before any message, so a later status is announced (A2), without a status role while empty', () => {
    render(
      <ToastProvider>
        <Trigger tone="info" />
      </ToastProvider>,
    );
    const region = screen.getByTestId('toast-live');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toBeEmptyDOMElement();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('fills the existing status region for an info message, with no alert', async () => {
    render(
      <ToastProvider>
        <Trigger tone="info" />
      </ToastProvider>,
    );
    const region = screen.getByTestId('toast-live');
    await userEvent.click(screen.getByRole('button', { name: 'go' }));
    expect(screen.getByTestId('toast-live')).toBe(region);
    expect(region).toHaveTextContent('Saved · ₪500.00 owed by Nour Studio');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the error tone, as an alert, for callers that pass only a message', async () => {
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'go' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Could not sign out');
    expect(screen.getByTestId('toast-live')).toBeEmptyDOMElement();
  });

  it('re-renders an identical second info message so it is announced again (review #6)', async () => {
    render(
      <ToastProvider>
        <Trigger tone="info" />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'go' }));
    const first = screen.getByText('Saved · ₪500.00 owed by Nour Studio');
    await userEvent.click(screen.getByRole('button', { name: 'go' }));
    const second = screen.getByText('Saved · ₪500.00 owed by Nour Studio');
    expect(second).not.toBe(first);
  });
});

function ActionTrigger({ tone }: { tone: 'error' | 'info' }) {
  const show = useToast();
  return (
    <button type="button" onClick={() => show('Left out of Jordan trip', { tone, action: { label: 'Undo', onAction: () => show('Undone', { tone: 'info' }) } })}>
      act
    </button>
  );
}

function IconTrigger() {
  const show = useToast();
  return (
    <button
      type="button"
      onClick={() => show('Saved', { tone: 'info', icon: <span data-testid="save-feedback-icon" /> })}
    >
      go
    </button>
  );
}

describe('Toast icon override (MUT-338)', () => {
  it('renders the caller-supplied icon instead of the default InfoIcon when provided', async () => {
    render(
      <ToastProvider>
        <IconTrigger />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'go' }));
    expect(screen.getByTestId('toast-live').querySelector('[data-testid="save-feedback-icon"]')).not.toBeNull();
  });

  it('falls back to the default InfoIcon when no icon is supplied', async () => {
    render(
      <ToastProvider>
        <Trigger tone="info" />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'go' }));
    expect(screen.getByTestId('toast-live').querySelector('[data-testid="save-feedback-icon"]')).toBeNull();
  });
});

describe('Toast actions (MUT-268)', () => {
  it.each(['info', 'error'] as const)('offers a pressable action in the %s tone and closes once it is used', async (tone) => {
    render(
      <ToastProvider>
        <ActionTrigger tone={tone} />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'act' }));
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo).toHaveClass('press');
    await userEvent.click(undo);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.getByTestId('toast-live')).toHaveTextContent('Undone');
  });
});

describe('Toast detail line (MUT-722)', () => {
  function WithDetail() {
    const show = useToast();
    return (
      <button type="button" onClick={() => show('Saved · ₪590.00 owed', { tone: 'info', detail: 'Finish setting up invoicing to issue its invoice.', action: { label: 'Set up', onAction: () => {} } })}>
        go
      </button>
    );
  }

  it('reads the quieter line with the message, beside the action', async () => {
    render(
      <ToastProvider>
        <WithDetail />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'go' }));
    const region = screen.getByTestId('toast-live');
    expect(region).toHaveTextContent('Saved · ₪590.00 owed');
    expect(region).toHaveTextContent('Finish setting up invoicing to issue its invoice.');
    expect(screen.getByRole('button', { name: 'Set up' })).toBeInTheDocument();
  });
});

describe('Toast drain bar (MUT-665, motion-statement-link)', () => {
  function DrainTrigger({ drain }: { drain?: boolean }) {
    const show = useToast();
    return (
      <button type="button" onClick={() => show('Link turned off', { tone: 'info', motion: 'undo', drain, action: { label: 'Undo', onAction: () => {} } })}>
        go
      </button>
    );
  }

  it('an undo toast with drain carries a quiet, hidden-from-readers bar that restarts on every show', async () => {
    render(
      <ToastProvider>
        <DrainTrigger drain />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'go' }));
    const bar = screen.getByTestId('toast-live').querySelector('.hp-toast-drain');
    expect(bar).not.toBeNull();
    expect(bar).toHaveAttribute('aria-hidden', 'true');
    const fill = bar!.firstElementChild;
    await userEvent.click(screen.getByRole('button', { name: 'go' }));
    expect(screen.getByTestId('toast-live').querySelector('.hp-toast-drain')!.firstElementChild).not.toBe(fill);
  });

  it('no drain, no bar', async () => {
    render(
      <ToastProvider>
        <DrainTrigger />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'go' }));
    expect(screen.getByTestId('toast-live').querySelector('.hp-toast-drain')).toBeNull();
  });

  describe('with the clock', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('holds while focused and then runs out the time it had left, as the bar does', () => {
      render(
        <ToastProvider>
          <DrainTrigger drain />
        </ToastProvider>,
      );
      fireEvent.click(screen.getByRole('button', { name: 'go' }));
      act(() => vi.advanceTimersByTime(3000));
      const undo = screen.getByRole('button', { name: 'Undo' });
      act(() => undo.focus());
      act(() => vi.advanceTimersByTime(20_000));
      expect(screen.getByTestId('toast-live')).toHaveTextContent('Link turned off');
      act(() => undo.blur());
      act(() => vi.advanceTimersByTime(2900));
      expect(screen.getByTestId('toast-live')).toHaveTextContent('Link turned off');
      act(() => vi.advanceTimersByTime(200));
      expect(screen.getByTestId('toast-live')).toBeEmptyDOMElement();
    });

    it('without a hold it goes at 6 s, the bar empty', () => {
      render(
        <ToastProvider>
          <DrainTrigger drain />
        </ToastProvider>,
      );
      fireEvent.click(screen.getByRole('button', { name: 'go' }));
      act(() => vi.advanceTimersByTime(5999));
      expect(screen.getByTestId('toast-live')).toHaveTextContent('Link turned off');
      act(() => vi.advanceTimersByTime(1));
      expect(screen.getByTestId('toast-live')).toBeEmptyDOMElement();
    });
  });

  /** MUT-1248: the tips' Fewer like this Undo lasts 5 s, held while hovered or focused like the others. */
  describe('a toast with its own duration', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('goes at its own ms, not 6 s', () => {
      function Own() {
        const show = useToast();
        return (
          <button type="button" onClick={() => show('Fewer like this from now on', { tone: 'info', ms: 5000, action: { label: 'Undo', onAction: () => {} } })}>
            go
          </button>
        );
      }
      render(
        <ToastProvider>
          <Own />
        </ToastProvider>,
      );
      fireEvent.click(screen.getByRole('button', { name: 'go' }));
      act(() => vi.advanceTimersByTime(4999));
      expect(screen.getByTestId('toast-live')).toHaveTextContent('Fewer like this from now on');
      act(() => vi.advanceTimersByTime(1));
      expect(screen.getByTestId('toast-live')).toBeEmptyDOMElement();
    });
  });
});

describe('toast lift (MUT-901)', () => {
  it('publishes the height of a toast that is up, so the after-save notice stacks above it, and clears it when it goes', () => {
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(52);
    const root = document.documentElement.style;
    function Fire() {
      const toast = useToast();
      return <button onClick={() => toast('Could not save')}>fire</button>;
    }
    const { unmount } = render(
      <ToastProvider>
        <Fire />
      </ToastProvider>,
    );
    expect(root.getPropertyValue('--hp-toast-lift')).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'fire' }));
    expect(root.getPropertyValue('--hp-toast-lift')).toBe('60px');
    unmount();
    expect(root.getPropertyValue('--hp-toast-lift')).toBe('');
    height.mockRestore();
  });
});

describe('Toast onClose (MUT-2206)', () => {
  function Undoable({ onClose, onAction }: { onClose: () => void; onAction: () => void }) {
    const show = useToast();
    return (
      <>
        <button type="button" onClick={() => show('Expense deleted', { tone: 'info', motion: 'undo', action: { label: 'Undo', onAction }, onClose })}>
          go
        </button>
        <button type="button" onClick={() => show('Saved', { tone: 'info' })}>
          other
        </button>
      </>
    );
  }
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it('runs once when the toast runs out', () => {
    const onClose = vi.fn();
    render(
      <ToastProvider>
        <Undoable onClose={onClose} onAction={vi.fn()} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'go' }));
    expect(onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(7000));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('runs when another toast replaces it', () => {
    const onClose = vi.fn();
    render(
      <ToastProvider>
        <Undoable onClose={onClose} onAction={vi.fn()} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'go' }));
    fireEvent.click(screen.getByRole('button', { name: 'other' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('never runs when its action is used', () => {
    const onClose = vi.fn();
    const onAction = vi.fn();
    render(
      <ToastProvider>
        <Undoable onClose={onClose} onAction={onAction} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'go' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    act(() => vi.advanceTimersByTime(7000));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });
});
