import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EmailSourceMark } from '../EmailSourceMark';

afterEach(cleanup);

/** MUT-1080: "from email" is the icon; its words show only on hover, focus-tap or tap. */
describe('EmailSourceMark', () => {
  it('shows the icon and none of its words until asked', () => {
    const { container } = render(<EmailSourceMark interactive label="From email" />);
    expect(container.querySelector('svg')).not.toBeNull();
    expect(container).not.toHaveTextContent('From email');
    expect(screen.getByRole('button', { name: 'From email' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('reveals the words on hover and puts them away on leaving', async () => {
    const user = userEvent.setup();
    render(<EmailSourceMark interactive label="From email · 5 Dec" />);
    await user.hover(screen.getByRole('button'));
    expect(screen.getByRole('tooltip')).toHaveTextContent('From email · 5 Dec');
    await user.unhover(screen.getByRole('button'));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  // fireEvent: a touch tap has no hover, and user-event's click would also hover the button
  it('reveals the words on a tap, toggles on the next one, and Escape or leaving the button puts them away', () => {
    render(<EmailSourceMark interactive label="From email" />);
    const button = screen.getByRole('button');
    fireEvent.click(button);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    expect(button).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(button);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.click(button);
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.click(button);
    fireEvent.blur(button);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('inside a link it is a labelled image with the words as its native tooltip, and no button', () => {
    const { container } = render(<EmailSourceMark label="From email" />);
    const mark = screen.getByRole('img', { name: 'From email' });
    expect(mark).toHaveAttribute('title', 'From email');
    expect(container.querySelector('button')).toBeNull();
    expect(container).not.toHaveTextContent('From email');
  });
});
