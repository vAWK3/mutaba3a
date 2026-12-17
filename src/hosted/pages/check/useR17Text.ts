import { useProfile } from '../../session/me';
import { useVatAtRisk } from '../../data/vatAtRiskQueries';
import { vatLineOf, type VatLine } from '../../data/vatAtRiskRules';
import type { Row } from '../../data/booksCheckRules';
import { useVatLineText } from '../statements/useVatLineText';

/**
 * MUT-1796 (R17, ADR-635): the Books check row for VAT at risk says what the VAT line on Needs receipt says (the figure
 * comes from the same read; Later hides the line, never this row). Where that read is not at hand, or names another
 * period, the row says the count only. `null` for every other rule.
 */
export function useR17Text(row: Row): { headline: string; meta: string } | null {
  const profile = useProfile();
  const risk = useVatAtRisk(profile.id);
  const text = useVatLineText();
  if (row.finding.rule !== 'R17' || row.action.type !== 'needsReceipt') return null;
  const { from, to } = row.action;
  const own = risk.data?.period?.start === from ? vatLineOf({ ...risk.data, later: false }) : null;
  const line: VatLine = own ?? { kind: 'count', figure: '0', count: row.finding.expenseIds.length, period: { key: '', start: from, end: to } };
  const { headline, meta } = text(line);
  return { headline, meta };
}
