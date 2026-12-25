import { useLanguage } from '../../../../lib/i18n/core';
import { ErrorIcon } from '../../../../components/icons/generated';

/** The drawer's one message slot: what went wrong with the last thing pressed. */
export function Problem({ code }: { code: string | null }) {
  const { t } = useLanguage();
  if (!code) return null;
  return (
    <p className="hp-banner hp-banner-error" role="alert">
      <ErrorIcon className="hp-banner-icon" />
      <span>{t(`hosted.docRequests.problem.${code}`)}</span>
    </p>
  );
}
