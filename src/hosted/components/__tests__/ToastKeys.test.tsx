import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ToastProvider, useToast } from '../Toast';

function Saver() {
  const toast = useToast();
  return (
    <>
      <button onClick={() => toast('Saved one', { tone: 'info' })}>one</button>
      <button onClick={() => toast('Saved two', { tone: 'info', detail: 'More' })}>two</button>
      <button onClick={() => toast('Saved three', { tone: 'info' })}>three</button>
    </>
  );
}

it('a toast that replaces another leaves nothing of the first behind', () => {
  render(<ToastProvider><Saver /></ToastProvider>);
  for (const name of ['one', 'two', 'three']) fireEvent.click(screen.getByRole('button', { name }));
  const live = screen.getByTestId('toast-live');
  expect(live.querySelectorAll('svg')).toHaveLength(1);
  expect(live).toHaveTextContent(/^Saved three$/);
});
