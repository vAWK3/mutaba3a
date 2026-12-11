import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../../../../lib/theme';
import { HostedLanguageProvider } from '../../../i18n/HostedLanguageProvider';
import { AuthLayout } from '../AuthLayout';

/** MUT-1626: the first screens carry the language control in a header landmark, so a person in the wrong language can switch before signing in. */
describe('AuthLayout language control (MUT-1626)', () => {
  it('puts the radio group in the page header, outside the main landmark', () => {
    render(
      <HostedLanguageProvider>
        <ThemeProvider>
          <AuthLayout>
            <p>content</p>
          </AuthLayout>
        </ThemeProvider>
      </HostedLanguageProvider>,
    );
    const header = screen.getByRole('banner');
    expect(within(header).getByRole('radiogroup')).toBeInTheDocument();
    expect(within(header).getAllByRole('radio').length).toBeGreaterThanOrEqual(2);
    expect(within(screen.getByRole('main')).queryByRole('radiogroup')).toBeNull();
  });
});
