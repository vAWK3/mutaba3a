import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { OfficeWroteMark } from '../OfficeWroteMark';
import { officeWriterText } from '../officeWriterText';
import { HostedLanguageProvider } from '../../i18n/HostedLanguageProvider';

/** MUT-1728: the mark the client sees on a row the office wrote. */

describe('OfficeWroteMark', () => {
  it('names the office as its accessible label and tooltip', () => {
    localStorage.setItem('mutaba3a-portal-language', 'en');
    render(
      <HostedLanguageProvider>
        <OfficeWroteMark writer={{ kind: 'added', office: 'Haddad & Khoury' }} />
      </HostedLanguageProvider>,
    );
    const mark = screen.getByRole('img', { name: 'Added by Haddad & Khoury' });
    expect(mark.getAttribute('title')).toBe('Added by Haddad & Khoury');
  });

  it('says Edited by for an owner row the office amended, and carries date and 24-hour time on the long line', () => {
    const t = (key: string, vars?: Record<string, string>) => `${key}|${JSON.stringify(vars ?? {})}`;
    expect(officeWriterText(t, { kind: 'edited', office: 'X' })).toBe('hosted.officeBook.writer.edited|{"office":"X"}');
    expect(officeWriterText(t, { kind: 'added', office: 'X' }, { date: '9 Dec', time: '14:32' })).toBe('hosted.officeBook.writer.addedOn|{"office":"X","date":"9 Dec","time":"14:32"}');
  });

  it('falls back to the accountant when the office has no name', () => {
    const t = (key: string) => key;
    expect(officeWriterText(t, { kind: 'added', office: null })).toBe('hosted.officeBook.writer.addedPlain');
  });
});
