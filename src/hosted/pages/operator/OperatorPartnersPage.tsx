import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { api, type PartnerFunnelRow, type PartnerReport, type PartnerReportQuery, type ReferralSource } from '../../api/client';
import { ErrorIcon } from '../../../components/icons/generated';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { saveBlobAs } from '../../data/download';
import { useOperatorPartners } from '../../data/operatorPartnerQueries';
import { formatMonth } from '../../format/reportFormat';
import { StepUpFailureBanner, useOperatorRun } from '../../operator/OperatorStepUp';
import { PARTNER_RANGE_KEYS, partnerRangeOf, validRange, type PartnerRange, type PartnerRangeKey } from '../../operator/partnerRange';
import type { PartnersSearch } from '../../operator/reportSearch';
import { OperatorPartnerDrawer } from './OperatorPartnerDrawer';
import { OperatorPartnerTermsPanel } from './OperatorPartnerTermsPanel';
import { FLAGS, RevenueLines, SOURCES, FlagBadge } from './partnerLabels';
import { DateInput } from '../../../components/ui/DateInput';

/**
 * MUT-1020 (epic MUT-579, wireframe A, ux.md F6): Operator › Partners. Range chips and source chips over one table: a
 * row per partner, then Total, then No partner (organic). A row opens its drawer. Export CSV goes through the step-up
 * (the data leaves the system). Revenue is one line per currency, never summed. Flags are shown, never acted on.
 * MUT-1065: the partner terms' status (draft or in force, and the operator's switch) sits above the report.
 */
const SKELETON_ROWS = 4;
type SourceChoice = ReferralSource | 'all';

const todayUtc = () => new Date().toISOString().slice(0, 10);

export function OperatorPartnersPage({ search, setSearch }: { search: PartnersSearch; setSearch: (next: PartnersSearch) => void }) {
  const t = useT();
  const { language } = useLanguage();
  const rangeKey: PartnerRangeKey = search.range ?? 'year';
  const fallback = partnerRangeOf('year', todayUtc());
  // An emptied date field stays empty (the page says the range is bad) rather than jumping back.
  const custom: PartnerRange = { from: search.from ?? (search.range === 'custom' ? '' : fallback.from), to: search.to ?? (search.range === 'custom' ? '' : fallback.to) };
  const source: SourceChoice = search.source ?? 'all';
  const setRangeKey = (next: PartnerRangeKey) => setSearch({ ...search, range: next === 'year' ? undefined : next, ...(next === 'custom' ? custom : { from: undefined, to: undefined }) });
  const setCustom = (next: PartnerRange) => setSearch({ ...search, from: next.from || undefined, to: next.to || undefined });
  const setSource = (next: SourceChoice) => setSearch({ ...search, source: next === 'all' ? undefined : next });
  const [open, setOpen] = useState<PartnerFunnelRow | null>(null);

  const range = rangeKey === 'custom' ? custom : partnerRangeOf(rangeKey, todayUtc());
  const usable = validRange(range);
  const query: PartnerReportQuery = { ...range, source: source === 'all' ? undefined : source };
  const report = useOperatorPartners(query, usable);

  return (
    <div className="hp-operator-partners">
      <OperatorPartnerTermsPanel />
      <div className="hp-partners-bar">
        <SegmentedControl
          value={rangeKey}
          onChange={(next) => setRangeKey(next as PartnerRangeKey)}
          ariaLabel={t('hosted.operator.partners.rangeLabel')}
          options={PARTNER_RANGE_KEYS.map((key) => ({ value: key, label: t(`hosted.operator.partners.range.${key}`) }))}
        />
        <span className="hp-partners-range" data-testid="partners-range">
          {rangeLabel(range, language)}
        </span>
        <CsvExport query={query} disabled={!usable} />
      </div>
      {rangeKey === 'custom' && <CustomRange value={custom} onChange={setCustom} />}
      <SegmentedControl
        className="hp-partners-sources"
        value={source}
        onChange={(next) => setSource(next as SourceChoice)}
        ariaLabel={t('hosted.operator.partners.sourceLabel')}
        options={[{ value: 'all' as SourceChoice, label: t('hosted.operator.partners.sources.all') }, ...SOURCES.map((s) => ({ value: s as SourceChoice, label: t(`hosted.operator.partners.sources.${s}`) }))]}
      />
      {!usable ? (
        <Empty title={t('hosted.operator.partners.badRange')} />
      ) : (
        <QueryView
          queries={[report]}
          data={report.data}
          isEmpty={(r) => r.partners.length === 0 && r.totals.signedUp === 0 && r.organic.signedUp === 0}
          loading={<Skeleton rows={SKELETON_ROWS} />}
          empty={<Empty title={t('hosted.operator.partners.empty')} />}
        >
          {(data) => <ReportTable report={data} busy={report.isPlaceholderData} onOpen={setOpen} />}
        </QueryView>
      )}
      {open && open.partnerUserId && <OperatorPartnerDrawer row={open} query={query} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** "Sep – Nov 2026" (Levantine in Arabic through getLocale); one month when the range is within it. */
function rangeLabel(range: PartnerRange, language: ReturnType<typeof useLanguage>['language']): string {
  const year = range.to.slice(0, 4);
  const from = formatMonth(range.from.slice(0, 7), language, `${year}-01-01`);
  const to = formatMonth(range.to.slice(0, 7), language, `${year}-01-01`);
  const sameMonth = range.from.slice(0, 7) === range.to.slice(0, 7);
  const label = sameMonth ? from : `${from} – ${to}`;
  return range.from.slice(0, 4) === year ? `${label} ${year}` : label;
}

function CustomRange({ value, onChange }: { value: PartnerRange; onChange: (next: PartnerRange) => void }) {
  const t = useT();
  return (
    <div className="hp-partners-custom">
      <label>
        {t('hosted.operator.partners.from')}
        <DateInput className="input" value={value.from} max={value.to || undefined} onChange={(e) => onChange({ ...value, from: e.target.value })} />
      </label>
      <label>
        {t('hosted.operator.partners.to')}
        <DateInput className="input" value={value.to} min={value.from || undefined} onChange={(e) => onChange({ ...value, to: e.target.value })} />
      </label>
    </div>
  );
}

function CsvExport({ query, disabled }: { query: PartnerReportQuery; disabled: boolean }) {
  const t = useT();
  const run = useOperatorRun(null);
  const [failed, setFailed] = useState(false);

  async function download() {
    setFailed(false);
    try {
      const file = await run.run(() => api.operatorPartnersCsv(query));
      if (file) saveBlobAs(file.blob, file.filename);
    } catch {
      setFailed(true);
    }
  }

  const label = run.label === 'plain' ? t('hosted.operator.partners.export') : run.label === 'passkey' ? t('hosted.operator.partners.exportWithPasskey') : t('hosted.operator.stepUp.confirmWithPasskey');
  return (
    <div className="hp-partners-export">
      <Button type="button" variant="secondary" disabled={disabled} isLoading={run.busy} keepLabelWhileLoading onClick={() => void download()}>
        {label}
      </Button>
      {run.failure && <StepUpFailureBanner failure={run.failure} error={run.failureError} />}
      {failed && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t('hosted.operator.failed')}</span>
        </div>
      )}
    </div>
  );
}

const FUNNEL = ['signedUp', 'conversionPct', 'inTrial', 'everPaid', 'paidTwice', 'retained60', 'churned', 'refunded'] as const;
type Figures = Pick<PartnerFunnelRow, 'signedUp' | 'conversionPct' | 'inTrial' | 'everPaid' | 'paidTwice' | 'retained60' | 'churned' | 'refunded' | 'revenue' | 'earned'>;

function ReportTable({ report, busy, onOpen }: { report: PartnerReport; busy: boolean; onOpen: (row: PartnerFunnelRow) => void }) {
  const t = useT();
  return (
    <div className="hp-partners-scroll" aria-busy={busy || undefined}>
      <table className="hp-partners-table">
        <thead>
          <tr>
            <td />
            <th scope="colgroup" colSpan={FUNNEL.length}>
              {t('hosted.operator.partners.groups.funnel')}
            </th>
            <th scope="colgroup" colSpan={2}>
              {t('hosted.operator.partners.groups.revenue')}
            </th>
            <td />
          </tr>
          <tr>
            <th scope="col">{t('hosted.operator.partners.cols.partner')}</th>
            {FUNNEL.map((col) => (
              <th scope="col" key={col}>
                {t(`hosted.operator.partners.cols.${col}`)}
              </th>
            ))}
            <th scope="col">{t('hosted.operator.partners.cols.revenue')}</th>
            <th scope="col">{t('hosted.operator.partners.cols.earned')}</th>
            <th scope="col">{t('hosted.operator.partners.cols.flags')}</th>
          </tr>
        </thead>
        <tbody>
          {report.partners.map((row) => (
            <tr key={row.partnerUserId ?? row.partnerEmail ?? 'removed'} data-partner-row={row.partnerUserId ?? ''}>
              <th scope="row">
                {row.partnerUserId ? (
                  <button type="button" className="hp-partners-open" onClick={() => onOpen(row)}>
                    <bdi dir="ltr">{row.partnerEmail ?? t('hosted.operator.partners.removed')}</bdi>
                  </button>
                ) : (
                  <bdi dir="ltr">{row.partnerEmail ?? t('hosted.operator.partners.removed')}</bdi>
                )}
              </th>
              <Cells figures={row} />
              <td>
                {FLAGS.filter((f) => row.flags[f] > 0).map((f) => (
                  <FlagBadge key={f} flag={f} count={row.flags[f]} />
                ))}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr data-partner-row="total">
            <th scope="row">{t('hosted.operator.partners.total')}</th>
            <Cells figures={report.totals} />
            <td />
          </tr>
          <tr data-partner-row="organic">
            <th scope="row">{t('hosted.operator.partners.organic')}</th>
            <Cells figures={report.organic} />
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Cells({ figures }: { figures: Figures }) {
  return (
    <>
      {FUNNEL.map((col) => (
        <td key={col}>
          <bdi dir="ltr">{col === 'conversionPct' ? (figures.conversionPct === null ? '—' : `${figures.conversionPct}%`) : figures[col]}</bdi>
        </td>
      ))}
      <td>
        <RevenueLines revenue={figures.revenue} />
      </td>
      <td>
        <bdi dir="ltr">{figures.earned}</bdi>
      </td>
    </>
  );
}
