import { useEffect, useMemo } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { useLanguage } from '../../../lib/i18n/core';
import type { EmployeeSummary, PayrollDoor } from '../../api/client';
import { trackForm101 } from '../../analytics/portalAnalytics';
import { useForm101Rows } from '../../data/form101Queries';
import { form101StateOf } from './form101Rules';

/** MUT-1905: the Employees list's problem chips (no form, defective, rejected) for the current tax year; one Defective event per year per profile. */
const SEEN_KEY = 'mtb3a.form101.defectiveSeen';

/** First time per tax year per profile that a Defective chip is drawn: one event, a per-viewer note in the browser. */
function seenBefore(profileId: string, year: number): boolean {
  try {
    const key = `${SEEN_KEY}.${profileId}.${year}`;
    if (localStorage.getItem(key)) return true;
    localStorage.setItem(key, '1');
    return false;
  } catch {
    return false;
  }
}

export function useForm101Chips(door: PayrollDoor, rows: readonly EmployeeSummary[], enabled: boolean, profileId: string) {
  const { t } = useLanguage();
  const today = useMemo(() => new Date(), []);
  const year = today.getFullYear();
  const reads = useForm101Rows(door, rows, year, enabled);
  const states = new Map(rows.map((row, i) => [row.id, reads[i]?.data ? form101StateOf(reads[i].data.versions, year, false, today) : 'ok'] as const));
  const anyDefective = [...states.values()].includes('defective');
  useEffect(() => {
    if (enabled && anyDefective && !seenBefore(profileId, year)) trackForm101('form101_defective_seen', { tax_year: year });
  }, [enabled, anyDefective, profileId, year]);
  return {
    chipOf(employeeId: string) {
      const state = states.get(employeeId);
      if (state === 'missing') return <Badge variant="warning">{t('hosted.employees.form101.missingForm')}</Badge>;
      if (state === 'defective') return <Badge variant="error">{t('hosted.employees.form101.defective')}</Badge>;
      if (state === 'rejected') return <Badge variant="warning">{t('hosted.employees.form101.rejected')}</Badge>;
      return null;
    },
  };
}

