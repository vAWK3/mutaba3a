import { useLanguage } from '../../../lib/i18n';
import { landingLanguageOf } from '../../../lib/i18n/languages';
import { LANDING_CAPTURES, type CaptureId } from '../captures';

/**
 * A real phone capture beside a chapter's mock, when one is registered in `captures.ts`. With none registered it
 * renders nothing, so the chapter shows its mock alone: there is never a placeholder image. A capture is decorative
 * (empty alt): the chapter's copy and its mock say what it shows.
 */
export function PhoneCapture({ id }: { id: CaptureId }) {
  const { language } = useLanguage();
  const capture = LANDING_CAPTURES[id]?.[landingLanguageOf(language)];
  if (!capture) return null;
  return (
    <span className="landing-phone-capture">
      <img src={capture.src} width={capture.width} height={capture.height} alt="" loading="lazy" decoding="async" />
    </span>
  );
}
