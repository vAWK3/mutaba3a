import './officeBook.css';
import { OfficeWroteIcon } from '../../components/icons/generated';
import { useLanguage } from '../../lib/i18n/core';
import { officeWriterText } from './officeWriterText';
import type { OfficeWriterOf } from '../pages/client-books/clientBookWriteRules';

/**
 * MUT-1728 (ADR-512 d5, MUT-1142's source-behind-an-icon rule): the mark on a row the accountant's office wrote or
 * amended. The words «Added by ‹office›» / «Edited by ‹office›» are the icon's accessible name and tooltip; the icon is
 * the picked `office-wrote` (variant A), mirrored in right-to-left reading.
 */
export function OfficeWroteMark({ writer }: { writer: OfficeWriterOf }) {
  const { t } = useLanguage();
  const label = officeWriterText(t, writer);
  return (
    <span className="hp-office-wrote" role="img" aria-label={label} title={label} data-testid="office-wrote-mark">
      <OfficeWroteIcon size={16} />
    </span>
  );
}
