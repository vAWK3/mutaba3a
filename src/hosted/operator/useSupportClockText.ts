import { useLanguage, useT } from '../../lib/i18n/core';
import type { SupportQueueRow } from '../data/operatorSupportQueries';
import { replyByWhen } from '../support/when';
import { timeLeft } from './supportClock';

/**
 * MUT-1385: a thread's clock in the console's words. The reply-by as the desk's wall clock («tomorrow 13:00», the same
 * words as the person's side, MUT-1384), and the state the server set: due soon says what is left, late says by how
 * much; on time says nothing more (colour is never the only signal).
 */
export function useSupportClockText() {
  const t = useT();
  const { language } = useLanguage();
  return {
    replyBy: (iso: string, now: Date = new Date()) => {
      const when = replyByWhen(iso, language, now);
      return t(`hosted.support.when.${when.kind}`, { time: when.time, day: when.day });
    },
    state: (row: Pick<SupportQueueRow, 'dueState' | 'replyBy'>, now: Date = new Date()): string | null => {
      if (row.dueState !== 'due_soon' && row.dueState !== 'late') return null;
      const left = timeLeft(row.replyBy, now);
      return t(row.dueState === 'late' || left.late ? 'hosted.operator.support.late' : 'hosted.operator.support.left', { hours: left.hours, minutes: left.minutes });
    },
  };
}

/** A closed thread's state: «Closed · Guide written», or just Closed when it has no outcome (an older close). */
export function closedText(t: ReturnType<typeof useT>, outcome: SupportQueueRow['outcome']): string {
  return outcome ? t('hosted.operator.support.closedWith', { outcome: t(`hosted.operator.support.outcome.${outcome}`) }) : t('hosted.operator.support.status.closed');
}
