import { useLanguage } from '../../lib/i18n/core';
import { OfficeWroteMark } from './OfficeWroteMark';
import { officeWriterText, officeWroteWhen } from './officeWriterText';
import { writerOf } from '../pages/client-books/clientBookWriteRules';
import type { Schemas } from '../api/client';

/**
 * MUT-1777: «Added by ‹office› · 9 December 14:32» in a drawer, for a row the accountant's office wrote or amended (the
 * mark, then the words). `officeView` is the office reading its own work inside a client's book: every `createdBy` is
 * "Added". Nothing renders for a row the office never touched.
 */
export function OfficeWriterLine({ createdBy, createdByUserId, meUserId, officeView = false, at }: { createdBy?: Schemas['OfficeWriter'] | undefined; createdByUserId?: string | null | undefined; meUserId?: string | null | undefined; officeView?: boolean; at?: string | undefined }) {
  const { t, language } = useLanguage();
  const writer = writerOf({ createdBy, createdByUserId }, officeView ? null : meUserId);
  if (!writer) return null;
  return (
    <p className="hp-office-wrote-line" data-testid="office-wrote-line">
      <OfficeWroteMark writer={writer} /> {officeWriterText(t, writer, at ? officeWroteWhen(at, language) : undefined)}
    </p>
  );
}
