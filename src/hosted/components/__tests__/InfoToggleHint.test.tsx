import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InfoToggleHint } from '../InfoToggleHint';

const hint = (onOpen = vi.fn()) =>
  render(
    <div>
      <InfoToggleHint line="One line." label="What does this mean?" onOpen={onOpen}>
        <button type="button" role="switch" aria-checked="false">
          Switch
        </button>
      </InfoToggleHint>
      <button type="button">Elsewhere</button>
    </div>,
  );

describe('InfoToggleHint (MUT-1578)', () => {
  it('opens its one line on a tap and closes on the next, telling onOpen once per opening', async () => {
    const onOpen = vi.fn();
    hint(onOpen);
    const info = screen.getByRole('button', { name: 'What does this mean?' });
    expect(info).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(info);
    expect(info).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('note')).toHaveTextContent('One line.');
    await userEvent.click(info);
    expect(info).toHaveAttribute('aria-expanded', 'false');
    expect(onOpen).toHaveBeenCalledTimes(1);
    await userEvent.click(info);
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it('is a button of its own, ties itself to the line and leaves the switch alone', async () => {
    hint();
    const info = screen.getByRole('button', { name: 'What does this mean?' });
    expect(info.getAttribute('aria-controls')).toBeTruthy();
    expect(info.closest('[role="switch"]')).toBeNull();
    await userEvent.click(info);
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  });

  it('closes on Escape and on a tap outside', async () => {
    hint();
    const info = screen.getByRole('button', { name: 'What does this mean?' });
    await userEvent.click(info);
    await userEvent.keyboard('{Escape}');
    expect(info).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(info);
    await userEvent.click(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(info).toHaveAttribute('aria-expanded', 'false');
  });

  it('hands the (i) to a function child, so a row with a wider control places it itself', async () => {
    render(
      <InfoToggleHint line="One line." label="What does this mean?">
        {(info) => (
          <div data-testid="row">
            Tips {info}
            <select aria-label="Level" />
          </div>
        )}
      </InfoToggleHint>,
    );
    const info = screen.getByRole('button', { name: 'What does this mean?' });
    expect(screen.getByTestId('row')).toContainElement(info);
    await userEvent.click(info);
    expect(info).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('note')).toHaveTextContent('One line.');
  });
});
