import { getLocale } from '../../lib/i18n/core';
import type { Language } from '../../lib/i18n/types';
import { CLOCK_24H } from '../format/dates';
import type { OfficeWriterOf } from '../pages/client-books/clientBookWriteRules';

export function officeWriterText(t: (key: string, vars?: Record<string, string>) => string, writer: OfficeWriterOf, when?: { date: string; time: string }): string {
  const named = writer.office !== null;
  if (!named) return t(`hosted.officeBook.writer.${writer.kind}Plain`);
  const office = writer.office as string;
  return when ? t(`hosted.officeBook.writer.${writer.kind}On`, { office, ...when }) : t(`hosted.officeBook.writer.${writer.kind}`, { office });
}


/** «9 كانون الأول» and «14:32» (24-hour, Levantine month names) for the long line in a drawer or history. */
export function officeWroteWhen(iso: string, language: Language): { date: string; time: string } {
  const at = new Date(iso);
  const locale = getLocale(language);
  return {
    date: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(at),
    time: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', ...CLOCK_24H }).format(at),
  };
}
