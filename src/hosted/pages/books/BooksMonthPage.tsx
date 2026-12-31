import { useState, type ReactNode } from 'react';
import { Navigate } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { CheckIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { useBooksState, useBooksYearMonths, type Books, type BooksMonth } from '../../data/booksMonths';
import type { BooksMonthSearch } from '../../data/filters';
import { formatMonth } from '../../format/ledger';
import { useProfile } from '../../session/me';
import { BooksCheck } from '../check/BooksCheck';
import { ReviewPart } from '../review/ReviewPage';
import { NeedsMonth } from '../statements/NeedsReceiptPage';
import { SectionHead } from '../waiting/WaitingSections';
import { PageHeader } from '../views/shared';
import { nextStepOf, STEP_TITLE, stepsOf, type Step, type StepKey } from './booksRules';
import { BooksStateChip } from './BooksStateChip';
import { CloseDialog, ClosedMonth, CloseStep } from './MonthClose';
import { useCloseState } from './closeState';
import { MonthStatements } from './MonthStatements';
import { MonthTail } from './MonthTail';
import '../waiting/waiting.css';
import './books.css';

/** A wrong address has no year: this one is asked for and the month is not in it. */
const yearOf = (month: string) => new Date(`${month}-01`).getUTCFullYear() || new Date().getUTCFullYear();

export interface BooksMonthPageProps {
  month: string;
  search: BooksMonthSearch;
  setSearch: (next: BooksMonthSearch) => void;
}

/** `/p/:id/books/:month` (MUT-2817, Basel's pick B): the month's steps in order beside the one that is open. */
export function BooksMonthPage(props: BooksMonthPageProps) {
  const profile = useProfile();
  const state = useBooksState(profile);
  const read = useBooksYearMonths(profile.id, yearOf(props.month), state.status === 'on');
  if (state.status === 'off') return <Navigate to={`/p/${profile.id}`} replace />;
  if (read.isError) return <Unreachable onRetry={() => void read.refetch()} />;
  if (state.status === 'pending' || !read.data) return <Skeleton rows={4} />;
  const month = read.data.months.find((m) => m.month === props.month);
  if (!month) return <Navigate to={`/p/${profile.id}/books`} replace />;
  return <MonthBody key={`${profile.id}:${month.month}`} profile={profile} books={state.books} month={month} search={props.search} setSearch={props.setSearch} />;
}

function MonthBody({ profile, books, month, search, setSearch }: Pick<BooksMonthPageProps, 'search' | 'setSearch'> & { profile: HostedProfile; books: Books; month: BooksMonth }) {
  const { t, language } = useLanguage();
  const name = formatMonth(month.month, language);
  const steps = stepsOf(month);
  // The step the page opened on stays open once it is finished, so its ending and the way on are seen
  const [first] = useState(() => nextStepOf(month));
  const open = month.closed ? null : (steps.find((s) => s.key === (search.part ?? first))?.key ?? null);
  const [asking, setAsking] = useState(false);
  const close = useCloseState(profile, month);
  const go = (step: StepKey) => setSearch({ part: step });

  return (
    <>
      <PageHeader title={name} back={{ to: `/p/${profile.id}/books`, label: t('hosted.booksCheck.g.books') }}>
        {/* A closed month says so once, in the pane */}
        {!month.closed && <BooksStateChip month={month} />}
      </PageHeader>
      <div className="hp-books-month">
        <div className="hp-books-side">
          {!month.closed && (
            <nav className="hp-books-steps" aria-label={name}>
              {steps.map((step, i) => (
                <StepRow
                  key={step.key}
                  step={step}
                  place={i + 1}
                  open={step.key === open}
                  note={step.key === 'check' && books.check?.changed ? t('hosted.booksCheck.changed') : null}
                  disabled={step.key === 'close' && !close.may}
                  onPick={() => {
                    go(step.key);
                    if (step.key === 'close') setAsking(true);
                  }}
                />
              ))}
            </nav>
          )}
          <MonthTail profile={profile} month={month.month} />
        </div>
        <section className="hp-books-pane" aria-label={open ? t(STEP_TITLE[open]) : name}>
          {month.closed ? (
            <ClosedMonth profile={profile} month={month} latest={books.closedThrough === month.month} />
          ) : open ? (
            <StepPane profile={profile} month={month} step={open} search={search} setSearch={setSearch} onStep={go} onAsk={() => setAsking(true)} />
          ) : (
            <div className="hp-books-done">
              <CheckIcon size={32} aria-hidden="true" />
            </div>
          )}
        </section>
      </div>
      {asking && !month.closed && (
        <CloseDialog
          profile={profile}
          month={month}
          first={books.closedThrough === null}
          earlier={books.all.filter((m) => m.month < month.month && !m.closed && m.left > 0)}
          onStep={(step) => {
            setAsking(false);
            go(step);
          }}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  );
}

function StepRow({ step, place, open, note, disabled, onPick }: { step: Step; place: number; open: boolean; note: string | null; disabled: boolean; onPick: () => void }) {
  const { t } = useLanguage();
  const finished = step.count === 0;
  return (
    <button type="button" className="hp-books-row press" aria-current={open ? 'step' : undefined} data-step={step.key} disabled={disabled} onClick={onPick}>
      <span className="hp-books-num" data-done={finished ? 'true' : undefined}>
        {finished ? <CheckIcon size={16} aria-hidden="true" /> : place}
      </span>
      <span className="hp-books-row-name">
        {t(STEP_TITLE[step.key])}
        {note && <span className="hp-books-row-sub">{note}</span>}
      </span>
      {step.count !== null && step.count > 0 && <span className="hp-books-count">{step.count}</span>}
    </button>
  );
}

const DONE_TEXT: Partial<Record<StepKey, string>> = { review: 'hosted.receipts.empty.to_review.title', statements: 'hosted.waiting.allDone', needs: 'hosted.statements.needs.empty' };

/** The way on from a finished step: the next with something left, else the close. */
function NextButton({ month, from, onStep, onAsk }: { month: BooksMonth; from: StepKey; onStep: (step: StepKey) => void; onAsk: () => void }) {
  const { t, language } = useLanguage();
  const profile = useProfile();
  const close = useCloseState(profile, month);
  const steps = stepsOf(month);
  const at = steps.findIndex((s) => s.key === from);
  const next = [...steps.slice(at + 1), ...steps.slice(0, at)].find((s) => (s.count ?? 0) > 0)?.key ?? (close.may ? 'close' : null);
  if (!next) return null;
  return next === 'close' ? (
    <Button
      disabled={!close.ready}
      onClick={() => {
        onStep('close');
        onAsk();
      }}
    >
      {t('hosted.close.closeMonth', { month: formatMonth(month.month, language) })}
    </Button>
  ) : (
    <Button onClick={() => onStep(next)}>{t(STEP_TITLE[next])}</Button>
  );
}

interface PaneProps {
  profile: HostedProfile;
  month: BooksMonth;
  step: StepKey;
  search: BooksMonthSearch;
  setSearch: (next: BooksMonthSearch) => void;
  onStep: (step: StepKey) => void;
  onAsk: () => void;
}

function StepPane({ profile, month, step, search, setSearch, onStep, onAsk }: PaneProps): ReactNode {
  const { t } = useLanguage();
  const count = stepsOf(month).find((s) => s.key === step)?.count ?? 0;
  const done = count === 0 && step !== 'close' && (
    <div className="hp-books-done">
      {DONE_TEXT[step] && (
        <>
          <CheckIcon size={32} aria-hidden="true" />
          <p>{t(DONE_TEXT[step])}</p>
        </>
      )}
      <NextButton month={month} from={step} onStep={onStep} onAsk={onAsk} />
    </div>
  );

  if (step === 'close') return <CloseStep profile={profile} month={month} onAsk={onAsk} />;
  if (step === 'check')
    return (
      <>
        <BooksCheck profileId={profile.id} readOnly={false} leaveTo={`/p/${profile.id}/books`} month={month.month} />
        {done}
      </>
    );
  if (step === 'statements')
    return (
      <>
        {count !== 0 && <SectionHead source="statements" count={count} />}
        {done}
        <MonthStatements month={month} />
      </>
    );
  if (done) return done;
  if (step === 'needs')
    return (
      <>
        <SectionHead source="needs_receipt" count={count!} />
        <NeedsMonth month={month.month} />
      </>
    );
  return (
    <div className="hp-wait-own">
      <ReviewPart
        view="all"
        month={month.month}
        noStatements
        open={search.item}
        setView={() => undefined}
        setOpen={(item) => setSearch({ part: 'review', ...(item ? { item } : {}) })}
        head={(bulk) => <SectionHead source="review" count={count!} bulk={bulk} />}
      />
    </div>
  );
}
