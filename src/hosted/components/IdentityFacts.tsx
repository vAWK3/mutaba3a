import type { FactRow } from '../data/identityFactRows';

/**
 * MUT-1948 (option B): one fact-row component for the three places that read the business identity: Business details
 * (each group's read state), the accountant's Full details, and Invoicing step 1's done rows (MUT-1964). Label and value;
 * numbers LTR; an empty value is «—». A mark (changed by the other side) sits under its value.
 */
export function IdentityFacts({ rows }: { rows: readonly FactRow[] }) {
  return (
    <dl className="hp-client-facts">
      {rows.map((row) => (
        <div className="hp-client-fact" key={row.field}>
          <dt>{row.label}</dt>
          <dd>
            {row.value && row.ltr ? (
              <bdi dir="ltr" className="hp-number">
                {row.value}
              </bdi>
            ) : row.value ? (
              <bdi dir="auto" className="hp-number">
                {row.value}
              </bdi>
            ) : (
              <span className="hp-muted">—</span>
            )}
            {row.extra}
            {row.changedLabel && (
              <span className="hp-changed-mark" data-testid={`changed-${row.field}`}>
                {row.changedLabel}
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
