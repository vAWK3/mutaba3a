import { useId, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { itemOf, useMoneyQuestions, useRegularAnswers } from '../../data/moneyInQueries';
import { moneyKindKey, type RegularItem, type RegularQuestion } from '../../data/moneyIn';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatMonthName } from '../../format/dates';
import { typedMinor } from '../../data/goalRules';
import { minorToDecimal } from '../../format/currencies';
import { useWriteGate } from '../../session/me';
import { RowSwitch } from '../YouRows';
import { Drawer } from '../Drawer';
import './moneyIn.css';

/**
 * MUT-2622: did a month's money come? One line a month, latest due first. Nothing is recorded without a press, and each
 * answer can be taken back. A statement that already has the money is linked, so it is counted once.
 */
export function MoneyQuestions({ profile }: { profile: HostedProfile }) {
  const { items, questions } = useMoneyQuestions(profile);
  const { writable } = useWriteGate();
  const answers = useRegularAnswers(profile.id);
  const shown = questions.flatMap((question) => {
    const item = itemOf(items, question);
    return item ? [{ question, item }] : [];
  });
  if (shown.length === 0) return null;
  return (
    <ul className="hp-mi-questions" data-testid="money-questions">
      {shown.map(({ question, item }) => (
        <Question key={`${question.itemId}:${question.month}`} question={question} item={item} writable={writable} answers={answers} />
      ))}
    </ul>
  );
}

function Question({ question, item, writable, answers }: { question: RegularQuestion; item: RegularItem; writable: boolean; answers: ReturnType<typeof useRegularAnswers> }) {
  const { t, language } = useLanguage();
  const id = useId();
  const [changing, setChanging] = useState(false);
  const { statement } = question;
  return (
    <li>
      <div className="hp-mi-question" role="group" aria-labelledby={id}>
        <div className="hp-mi-question-head">
          <h2 id={id} className="hp-mi-question-title">
            {t(moneyKindKey(item.moneyKind))} · {formatMonthName(question.month, language)}
          </h2>
        </div>
        <DecimalAmount value={statement ? statement.amount : question.amount} currency={question.currency} />
        {(item.name || statement) && (
          <span className="hp-mi-sub">
            {item.name && <bdi dir="auto">{item.name}</bdi>}
            {item.name && statement && ' · '}
            {statement && t('hosted.moneyIn.inStatement')}
          </span>
        )}
        {writable && (
          <div className="hp-mi-answers">
            <Button size="sm" disabled={answers.busy} onClick={() => void answers.answer(item, question.month, statement ? { answer: 'RECEIVED', paymentId: statement.paymentId } : { answer: 'RECEIVED' })}>
              {t('hosted.moneyIn.received')}
            </Button>
            {!statement && (
              <>
                <Button size="sm" variant="secondary" disabled={answers.busy} onClick={() => setChanging(true)}>
                  {t('hosted.moneyIn.change')}
                </Button>
                <Button size="sm" variant="secondary" disabled={answers.busy} onClick={() => void answers.answer(item, question.month, { answer: 'NOT_RECEIVED' })}>
                  {t('hosted.moneyIn.notReceived')}
                </Button>
              </>
            )}
          </div>
        )}
        {changing && <ChangeAmount question={question} item={item} answers={answers} onClose={() => setChanging(false)} />}
      </div>
    </li>
  );
}

/** What really came, this month or from now on. */
function ChangeAmount({ question, item, answers, onClose }: { question: RegularQuestion; item: RegularItem; answers: ReturnType<typeof useRegularAnswers>; onClose: () => void }) {
  const { t, language } = useLanguage();
  const id = useId();
  const minor = typedMinor(question.amount, question.currency);
  const [text, setText] = useState(minor === null ? '' : minorToDecimal(minor, question.currency).replace(/\.0+$/, ''));
  const [ahead, setAhead] = useState(false);
  const [error, setError] = useState(false);
  const save = async () => {
    const typed = typedMinor(text, question.currency);
    if (typed === null) return setError(true);
    if (await answers.answer(item, question.month, { answer: 'RECEIVED', amount: minorToDecimal(typed, question.currency), ...(ahead ? { ahead: true } : {}) })) onClose();
  };
  return (
    <Drawer
      title={`${t(moneyKindKey(item.moneyKind))} · ${formatMonthName(question.month, language)}`}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={id} disabled={answers.busy}>
            {t('hosted.moneyIn.received')}
          </Button>
        </div>
      }
    >
      <form
        id={id}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="form-group">
          <label className="form-label" htmlFor={`${id}-amount`}>
            {t('hosted.moneyIn.amount')} <bdi>{question.currency}</bdi>
          </label>
          <input
            id={`${id}-amount`}
            className="input"
            type="text"
            inputMode="decimal"
            dir="ltr"
            autoComplete="off"
            value={text}
            aria-invalid={error || undefined}
            onChange={(e) => {
              setText(e.target.value);
              setError(false);
            }}
          />
          {error && (
            <p className="form-error" role="alert">
              {t('hosted.conversions.errors.amountInvalid')}
            </p>
          )}
        </div>
        <div className="hp-you-box">
          <RowSwitch label={t('hosted.moneyIn.comingMonths')} on={ahead} onToggle={() => setAhead((v) => !v)} />
        </div>
      </form>
    </Drawer>
  );
}
