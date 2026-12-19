import type { ReactNode } from 'react';
import { answerAnchor, answersForPath, ANSWERS, type Answer } from '../../../content/answers';
import type { HelpLanguage } from '../../../content/help/types.ts';
import { HELP_COPY, formatHelpDate } from '../help/copy';
import { useHelpLanguage } from '../help/HelpShell';
import { SITE_COPY } from './siteCopy';

/**
 * MUT-2254 (ADR-660): one answer as the page shows it: the question as a heading, the direct answer first, then
 * "Source · Reviewed by … · Last reviewed …". Plain HTML, so it reads with JavaScript off. The FAQPage markup is built
 * from the same `Answer` (siteSeo `withAnswers`), so what a machine reads is what the page shows.
 */
export function AnswerBlock({ answer, language }: { answer: Answer; language: HelpLanguage }) {
  const { q, a, more } = answer.text[language];
  const copy = SITE_COPY[language].blog;
  const meta: Array<{ key: string; node: ReactNode }> = [
    ...answer.sources.map((source) => ({
      key: source.url,
      node: (
        <>
          {HELP_COPY[language].source}:{' '}
          <a href={source.url} rel="noopener">
            {source.label[language]}
          </a>
        </>
      ),
    })),
    ...(answer.reviewer ? [{ key: 'reviewer', node: <>{copy.reviewedBy} {answer.reviewer.name}, {answer.reviewer.role[language]}</> }] : []),
    ...(answer.lastReviewed
      ? [{ key: 'date', node: <>{answer.status === 'published' ? copy.lastUpdated : copy.lastReviewed} <time dateTime={answer.lastReviewed}>{formatHelpDate(answer.lastReviewed, language)}</time></> }]
      : []),
  ];
  return (
    <div className="site-answer" id={answerAnchor(answer.id)} data-part="site-answer" data-answer-kind={answer.kind}>
      <h3>{q}</h3>
      <p>{a}</p>
      {more && <p>{more}</p>}
      {meta.length > 0 && (
        <p className="site-answer-meta">
          {meta.map((item, index) => (
            <span key={item.key}>
              {index > 0 && ' · '}
              {item.node}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

/** The answers a page shows (by its root path), under one "Questions" heading; nothing when the bank has none for it. */
export function AnswersSection({ path, answers = ANSWERS }: { path: string; answers?: Pick<typeof ANSWERS, 'built'> }) {
  const language = useHelpLanguage();
  const shown = answersForPath(answers, path);
  if (shown.length === 0) return null;
  return (
    <section className="site-answers" aria-labelledby={`site-answers-title-${shown[0]?.id}`}>
      <h2 id={`site-answers-title-${shown[0]?.id}`}>{HELP_COPY[language].questions}</h2>
      {shown.map((answer) => (
        <AnswerBlock key={answer.id} answer={answer} language={language} />
      ))}
    </section>
  );
}
