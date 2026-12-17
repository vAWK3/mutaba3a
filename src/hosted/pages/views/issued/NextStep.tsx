import { useLanguage } from '../../../../lib/i18n/core';

/** MUT-2142: the rail's Next step heading and its one line; nothing at all when the server names no main step. */
export function NextStep({ meta }: { meta: string | null }) {
  const { t } = useLanguage();
  return (
    <section className="hp-next-step" data-testid="next-step" aria-labelledby="hp-next-step-title">
      <h2 id="hp-next-step-title">{t('hosted.issueFirst.nextStep')}</h2>
      {meta && <p>{meta}</p>}
    </section>
  );
}
