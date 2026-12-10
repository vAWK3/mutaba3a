import { useLanguage, useT } from '../../lib/i18n/core';
import { listWhen, replyByWhen } from './when';

/** MUT-1384: the desk's times as the person reads them («بكرا 13:00», «أمس», «5 كانون الأول»). */
export function useWhenText() {
  const t = useT();
  const { language } = useLanguage();
  return {
    replyBy: (iso: string, now: Date = new Date()) => {
      const when = replyByWhen(iso, language, now);
      return t(`hosted.support.when.${when.kind}`, { time: when.time, day: when.day });
    },
    listed: (iso: string, now: Date = new Date()) => {
      const when = listWhen(iso, language, now);
      return when.kind === 'yesterday' ? t('hosted.support.when.yesterday') : when.text;
    },
  };
}
