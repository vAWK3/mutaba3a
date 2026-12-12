import { useId, useState, type ReactNode } from 'react';
import { DateField } from '../../../components/ui/DateField';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { ApiError, api, type ProductNewsDraft, type ProductNewsIssue, type ProductNewsList, type ProductNewsRun } from '../../api/client';
import { Drawer } from '../../components/Drawer';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { RowButton, RowGroup, RowSwitch } from '../../components/YouRows';
import { OPERATOR_PRODUCT_NEWS_KEY, useOperatorProductNews } from '../../data/operatorProductNewsQueries';
import { formatInstant } from '../../format/dates';
import { OperatorConfirm, StepUpFailureBanner, useOperatorRun } from '../../operator/OperatorStepUp';

/**
 * MUT-1233 (epic MUT-1222, ADR-445): Operator › Product news. One row per month's issue: Draft, Approved or Sent. A drawer
 * writes it (month, one subject and one Markdown body per language, the features it covers); each row previews the mail per
 * language as the person will read it, then Approve (needs Arabic and English) and Send (needs Approve) in the row, through
 * the operator step-up. Send reaches everyone who has not opted out, once per month; the flag decides whether it sends at all.
 */
type Locale = 'ar' | 'en' | 'he';
const LOCALES: readonly Locale[] = ['ar', 'en', 'he'];
const FEATURES = ['scan', 'bankTexts', 'portal'] as const;
const SKELETON_ROWS = 3;
const BODY_ROWS = 10;

const currentMonth = () => new Date().toISOString().slice(0, 7);
const blank = (): ProductNewsDraft => ({ subject: { ar: '', en: '', he: '' }, body: { ar: '', en: '', he: '' }, features: [] });

export function OperatorProductNews() {
  const t = useT();
  const query = useOperatorProductNews();
  const [editing, setEditing] = useState<{ month: string; issue: ProductNewsIssue | null } | null>(null);
  return (
    <div className="hp-operator-moments" data-product-news>
      <div className="hp-operator-usage-bar">
        <Button type="button" variant="secondary" onClick={() => setEditing({ month: currentMonth(), issue: null })}>
          {t('hosted.operator.productNews.new')}
        </Button>
        {query.data && !query.data.enabled && (
          <p className="hp-operator-moments-holdout" data-flag-off>
            {t('hosted.operator.productNews.off')}
          </p>
        )}
      </div>
      <QueryView queries={[query]} data={query.data} isEmpty={(d) => d.issues.length === 0} loading={<Skeleton rows={SKELETON_ROWS} />} empty={<Empty title={t('hosted.operator.productNews.empty')} />}>
        {(data) => (
          <RowGroup label={t('hosted.operator.productNews.listLabel')}>
            {data.issues.map((issue) => (
              <IssueBlock key={issue.month} issue={issue} list={data} onEdit={() => setEditing({ month: issue.month, issue })} />
            ))}
          </RowGroup>
        )}
      </QueryView>
      {editing && <IssueDrawer month={editing.month} issue={editing.issue} stepUpUntil={query.data?.stepUpUntil ?? null} onClose={() => setEditing(null)} />}
    </div>
  );
}

function setIssue(old: ProductNewsList | undefined, next: ProductNewsIssue): ProductNewsList | undefined {
  if (!old) return old;
  const rest = old.issues.filter((i) => i.month !== next.month);
  return { ...old, issues: [next, ...rest].sort((a, b) => b.month.localeCompare(a.month)) };
}

type Action = 'approve' | 'send';

/** A language's own text in its own direction. `dir` stays a constant per element (direction.test): English reads left to right, Arabic and Hebrew right to left. */
function InLocale({ locale, children }: { locale: Locale; children: ReactNode }) {
  return locale === 'en' ? <div dir="ltr">{children}</div> : <div dir="rtl">{children}</div>;
}

function IssueBlock({ issue, list, onEdit }: { issue: ProductNewsIssue; list: ProductNewsList; onEdit: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const queryClient = useQueryClient();
  const run = useOperatorRun(list.stepUpUntil);
  const [locale, setLocale] = useState<Locale>('en');
  const [confirming, setConfirming] = useState<Action | null>(null);
  const [outcome, setOutcome] = useState<ProductNewsRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const preview = issue.preview[locale];
  const blocked = issue.problems.length > 0;

  async function act(action: Action) {
    setError(null);
    try {
      if (action === 'approve') {
        const next = await run.run(() => api.approveOperatorProductNews(issue.month));
        if (!next) return;
        queryClient.setQueryData<ProductNewsList>(OPERATOR_PRODUCT_NEWS_KEY, (old) => setIssue(old, next));
      } else {
        const result = await run.run(() => api.sendOperatorProductNews(issue.month));
        if (!result) return;
        setOutcome(result);
        await queryClient.invalidateQueries({ queryKey: OPERATOR_PRODUCT_NEWS_KEY });
      }
      setConfirming(null);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 422) setError(t('hosted.operator.productNews.incomplete'));
      else run.setFailure('failed');
    }
  }

  const sub = (
    <>
      <span className="hp-operator-moment-line">{issue.subject.en || issue.subject.ar || issue.subject.he}</span>
      <span className="hp-operator-moment-line">
        {issue.status === 'SENT' && issue.sentAt
          ? t('hosted.operator.productNews.sentLine', { date: formatInstant(issue.sentAt, language), count: issue.recipients ?? 0 })
          : issue.status === 'APPROVED' && issue.approvedAt
            ? t('hosted.operator.productNews.approvedLine', { name: issue.approvedBy ?? '', date: formatInstant(issue.approvedAt, language) })
            : issue.problems.map((p) => t(`hosted.operator.productNews.problem.${p}`)).join(' · ')}
      </span>
    </>
  );

  return (
    <div data-issue={issue.month} data-status={issue.status}>
      <RowButton label={<bdi>{issue.month}</bdi>} sub={sub} tail={t(`hosted.operator.productNews.status.${issue.status}`)} onClick={onEdit} />
      <SegmentedControl
        value={locale}
        onChange={(next) => setLocale(next as Locale)}
        ariaLabel={t('hosted.operator.productNews.previewLabel')}
        options={LOCALES.map((l) => ({ value: l, label: t(`hosted.operator.productNews.locale.${l}`) }))}
      />
      <InLocale locale={locale}>
        <section className="hp-operator-news-preview" aria-label={t('hosted.operator.productNews.previewLabel')} data-preview={locale}>
          {preview ? (
            <>
              <p className="hp-operator-news-subject">{preview.subject}</p>
              {preview.headline && <p className="hp-operator-news-headline">{preview.headline}</p>}
              {preview.paragraphs.map((text, i) => (
                <p key={i}>{text}</p>
              ))}
            </>
          ) : (
            <p className="hp-operator-moments-holdout">{t('hosted.operator.productNews.noText')}</p>
          )}
        </section>
      </InLocale>
      {issue.status !== 'SENT' && confirming === null && (
        <Button type="button" variant="primary" disabled={issue.status === 'DRAFT' && blocked} onClick={() => setConfirming(issue.status === 'DRAFT' ? 'approve' : 'send')}>
          {t(issue.status === 'DRAFT' ? 'hosted.operator.productNews.approve' : 'hosted.operator.productNews.send')}
        </Button>
      )}
      {confirming && (
        <OperatorConfirm
          text={t(`hosted.operator.productNews.${confirming}Confirm`, { month: issue.month })}
          labels={{ plain: t(`hosted.operator.productNews.${confirming}`), passkey: t(`hosted.operator.productNews.${confirming}Passkey`) }}
          variant="primary"
          run={run}
          error={error ? <p className="input-error-message" role="alert">{error}</p> : undefined}
          onConfirm={() => void act(confirming)}
          onCancel={() => {
            run.clear();
            setError(null);
            setConfirming(null);
          }}
        />
      )}
      {outcome && (
        <p className="hp-operator-moments-holdout" role="status" data-send-result={outcome.status}>
          {outcome.status === 'sent'
            ? t('hosted.operator.productNews.result.sent', { count: outcome.sent })
            : t(`hosted.operator.productNews.result.${outcome.status === 'incomplete' ? 'incomplete' : outcome.reason ?? 'none'}`, { count: outcome.sent })}
        </p>
      )}
    </div>
  );
}

function IssueDrawer({ month: initialMonth, issue, stepUpUntil, onClose }: { month: string; issue: ProductNewsIssue | null; stepUpUntil: string | null; onClose: () => void }) {
  const t = useT();
  const ids = useId();
  const queryClient = useQueryClient();
  const run = useOperatorRun(stepUpUntil);
  const [month, setMonth] = useState(initialMonth);
  const [draft, setDraft] = useState<ProductNewsDraft>(() => (issue ? { subject: issue.subject, body: issue.body, features: issue.features as ProductNewsDraft['features'] } : blank()));
  const [failed, setFailed] = useState<'save' | 'sent' | false>(false);
  const sent = issue?.status === 'SENT';
  const text = (kind: 'subject' | 'body', locale: Locale, value: string) => setDraft((d) => ({ ...d, [kind]: { ...d[kind], [locale]: value } }));
  const toggle = (id: (typeof FEATURES)[number]) => setDraft((d) => ({ ...d, features: d.features.includes(id) ? d.features.filter((f) => f !== id) : [...d.features, id] }));

  async function save() {
    setFailed(false);
    try {
      const next = await run.run(() => api.saveOperatorProductNews(month, draft));
      if (!next) return;
      queryClient.setQueryData<ProductNewsList>(OPERATOR_PRODUCT_NEWS_KEY, (old) => setIssue(old, next));
      onClose();
    } catch (caught) {
      setFailed(caught instanceof ApiError && caught.status === 409 ? 'sent' : 'save');
    }
  }

  const footer = sent ? undefined : (
    <Button type="button" variant="primary" isLoading={run.busy} onClick={() => void save()}>
      {t('common.save')}
    </Button>
  );
  return (
    <Drawer title={t('hosted.operator.productNews.drawerTitle')} onClose={onClose} closeLabel={t('common.close')} footer={footer}>
      {failed && (
        <div className="hp-banner hp-banner-error" role="alert">
          <span>{failed === 'sent' ? t('hosted.operator.productNews.alreadySent') : t('hosted.operator.failed')}</span>
        </div>
      )}
      {run.failure && <StepUpFailureBanner failure={run.failure} error={run.failureError} />}
      <div className="form-group">
        <label className="form-label" htmlFor={`${ids}-month`}>
          {t('hosted.operator.productNews.month')}
        </label>
        <DateField id={`${ids}-month`} mode="month" value={month} disabled={issue !== null || sent} onValueChange={setMonth} />
      </div>
      {LOCALES.map((locale) => (
        <fieldset key={locale} className="form-group" data-locale={locale}>
          <legend className="form-label">{t(`hosted.operator.productNews.locale.${locale}`)}</legend>
          <label className="form-label" htmlFor={`${ids}-${locale}-subject`}>
            {t('hosted.operator.productNews.subject')}
          </label>
          <InLocale locale={locale}>
            <input id={`${ids}-${locale}-subject`} className="input" value={draft.subject[locale]} disabled={sent} onChange={(event) => text('subject', locale, event.target.value)} />
          </InLocale>
          <label className="form-label" htmlFor={`${ids}-${locale}-body`}>
            {t('hosted.operator.productNews.body')}
          </label>
          <InLocale locale={locale}>
            <textarea id={`${ids}-${locale}-body`} className="input" rows={BODY_ROWS} value={draft.body[locale]} disabled={sent} onChange={(event) => text('body', locale, event.target.value)} />
          </InLocale>
        </fieldset>
      ))}
      <RowGroup label={t('hosted.operator.productNews.features')}>
        {FEATURES.map((id) => (
          <RowSwitch key={id} label={t(`hosted.operator.productNews.feature.${id}`)} on={draft.features.includes(id)} inert={sent} onToggle={() => toggle(id)} />
        ))}
      </RowGroup>
    </Drawer>
  );
}
