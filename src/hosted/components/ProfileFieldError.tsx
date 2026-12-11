import { useT } from '../../lib/i18n/core';

/** The inline message under a profile form field (MUT-899: one helper for the create and edit forms). */
export function ProfileFieldError({ message, id }: { message: string | undefined; id?: string }) {
  const t = useT();
  return message ? (
    <p className="form-error" id={id}>
      {t(message)}
    </p>
  ) : null;
}
