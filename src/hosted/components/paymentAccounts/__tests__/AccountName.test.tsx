import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { AccountName } from '../AccountName';

/** MUT-2090: the masked tail is one left-to-right unit after the name, in every language, so a right-to-left line never splits it. */

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

describe('AccountName', () => {
  it.each(['en', 'ar', 'he'])('isolates the tail as an LTR unit and the name in its own bdi (%s)', (language) => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
    const { container } = render(
      <HostedLanguageProvider>
        <AccountName account={{ kind: 'CARD', label: 'Isracard', tail: '4821' }} />
      </HostedLanguageProvider>,
    );
    const tail = container.querySelector('.hp-account-tail')!;
    expect(tail.tagName).toBe('BDI');
    expect(tail).toHaveAttribute('dir', 'ltr');
    expect(tail.textContent).toBe('•••• 4821');
    const label = container.querySelector('.hp-account-label')!;
    expect(label.tagName).toBe('BDI');
    expect(label.textContent).toBe('Isracard');
    expect(label.compareDocumentPosition(tail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
