import { useLanguage } from '../../../lib/i18n/core';
import type { PayrollDoor } from '../../api/client';
import { useForm101Queue } from '../../data/form101Queries';
import { oldestFirst } from './form101Rules';

/**
 * MUT-1905 (ux.md E6, Basel's refinement 7): no queue drawer. "Waiting for review · n" is a group at the top of the
 * Employees list (rows oldest first, the action a link button, hidden when nothing waits), and the rows carry chips
 * only for problems (no form, defective, rejected). A year with every form accepted shows nothing at all.
 */
export function Form101Waiting({ door, onReview }: { door: PayrollDoor; onReview: (employeeId: string, versionId: string) => void }) {
  const { t } = useLanguage();
  const queue = useForm101Queue(door, true);
  const items = oldestFirst(queue.data?.items ?? []);
  if (items.length === 0) return null;
  return (
    <section className="hp-emp-waiting" aria-label={t('hosted.employees.form101.waitingGroup', { n: items.length })}>
      <h3>{t('hosted.employees.form101.waitingGroup', { n: items.length })}</h3>
      <ul>
        {items.map((item) => (
          <li key={item.versionId}>
            <span dir="auto">{`${item.firstName ?? ''} ${item.lastName ?? ''}`.trim()}</span>
            <button type="button" className="hp-link-button" onClick={() => onReview(item.employeeId, item.versionId)}>{t('hosted.employees.form101.review')}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
