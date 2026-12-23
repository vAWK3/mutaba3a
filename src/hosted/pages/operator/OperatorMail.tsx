import { useT } from '../../../lib/i18n/core';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { useOperatorMail } from '../../data/operatorMailQueries';

/**
 * MUT-2052 (epic MUT-2048, ADR-745): Operator › Mail. One row per campaign mail and issue, newest first: how many people it
 * was sent to, and how many of them it bounced for, clicked, used the feature it teaches, or unsubscribed. The partners
 * report's table recipe. Counts only, no person.
 */
const COUNTS = ['sent', 'bounced', 'clicked', 'converted', 'optedOut'] as const;
const SKELETON_ROWS = 3;

export function OperatorMail() {
  const t = useT();
  const query = useOperatorMail();
  return (
    <div className="hp-operator-moments">
      {query.data && !query.data.enabled && (
        <p className="hp-operator-moments-holdout" data-flag-off>
          {t('hosted.operator.mail.off')}
        </p>
      )}
      <QueryView queries={[query]} data={query.data} isEmpty={(d) => d.campaigns.length === 0} loading={<Skeleton rows={SKELETON_ROWS} />} empty={<Empty title={t('hosted.operator.mail.empty')} />}>
        {(data) => (
          <div className="hp-partners-scroll">
            <table className="hp-partners-table">
              <thead>
                <tr>
                  <th scope="col">{t('hosted.operator.mail.cols.mail')}</th>
                  <th scope="col">{t('hosted.operator.mail.cols.campaign')}</th>
                  {COUNTS.map((col) => (
                    <th scope="col" key={col}>
                      {t(`hosted.operator.mail.cols.${col}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.campaigns.map((row) => (
                  <tr key={`${row.mail} ${row.campaign}`} data-mail-row={`${row.mail} ${row.campaign}`}>
                    <th scope="row">{t(`hosted.operator.mail.mail.${row.mail}`)}</th>
                    <td>
                      <bdi>{row.campaign}</bdi>
                    </td>
                    {COUNTS.map((col) => (
                      <td key={col} data-count={col}>
                        <bdi>{row[col]}</bdi>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </QueryView>
    </div>
  );
}
