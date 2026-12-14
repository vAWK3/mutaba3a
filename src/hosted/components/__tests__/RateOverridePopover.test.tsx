import { StrictMode, createRef } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../../lib/theme';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { RateOverridePopover } from '../issuing/RateOverridePopover';

/** MUT-1868: the rate popover stays open under React StrictMode (dev and QA mount effects twice); it cancels only when it really goes. */
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});

function renderPopover(strict: boolean) {
  const onCancel = vi.fn();
  const anchor = createRef<HTMLElement>();
  const tree = (
    <ThemeProvider>
      <HostedLanguageProvider>
        <RateOverridePopover initial="" reference={{ rate: '3.64200000', rateDate: '2026-12-11' }} anchorRef={anchor} onDraft={() => {}} onDone={() => {}} onUseOfficial={() => {}} onCancel={onCancel} />
      </HostedLanguageProvider>
    </ThemeProvider>
  );
  const view = render(strict ? <StrictMode>{tree}</StrictMode> : tree);
  return { onCancel, view };
}

describe('RateOverridePopover', () => {
  it('does not cancel itself when StrictMode mounts its effects twice', async () => {
    const { onCancel } = renderPopover(true);
    expect(await screen.findByRole('textbox', { name: 'Rate' })).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('cancels when it goes away without Done', async () => {
    const { onCancel, view } = renderPopover(true);
    view.unmount();
    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));
  });
});
