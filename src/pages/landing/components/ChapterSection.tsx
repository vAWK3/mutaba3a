import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useInView } from '../../../hooks/useInView';
import { usePrefersReducedMotion } from '../../../hooks/usePrefersReducedMotion';

/** How much of the visual must be on screen before it rises in. */
const REVEAL_THRESHOLD = 0.15;

interface ChapterSectionProps {
  /** Stable name for the chapter; also the `data-part` the page structure test reads. */
  part: string;
  title: string;
  body: string;
  /** Left out while a chapter has no picture yet: the copy then spans the row alone. */
  visual?: ReactNode;
  /** Put the visual on the reading-start side instead of the end. */
  flip?: boolean;
  /** Anything the chapter adds under its paragraph, in the copy column (MUT-173: the phone platforms). */
  extra?: ReactNode;
  /** The chapter's scene, above its heading in the copy column (2026-11 refresh). */
  art?: ReactNode;
}

/** One idea per chapter: a big line, a short paragraph, and one visual. */
export function ChapterSection({ part, title, body, visual, flip = false, extra, art }: ChapterSectionProps) {
  const headingId = `${part}-title`;
  const figureRef = useRef<HTMLElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const seen = useInView(figureRef, { once: true, threshold: REVEAL_THRESHOLD });

  // The visual rises and fades in once (MUT-77, L10). It is only held back when
  // it starts below the fold, motion is allowed, and an observer exists to
  // bring it back; anything else would risk content stuck invisible. The
  // attribute is set on the DOM directly: React never renders it, and this
  // needs the element's position, which only exists after layout.
  useLayoutEffect(() => {
    const figure = figureRef.current;
    if (!figure || reducedMotion || typeof IntersectionObserver === 'undefined') return;
    if (figure.getBoundingClientRect().top < window.innerHeight) return;
    figure.dataset.reveal = 'pending';
    // Only on mount: a figure already shown never hides again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const figure = figureRef.current;
    if (seen && figure?.dataset.reveal === 'pending') figure.dataset.reveal = 'done';
  }, [seen]);

  return (
    <section
      data-part={part}
      aria-labelledby={headingId}
      className={`landing-section landing-chapter${flip ? ' landing-chapter--flip' : ''}${visual ? '' : ' landing-chapter--copy-only'}`}
    >
      <div className="landing-container landing-chapter-layout">
        <div className="landing-chapter-copy">
          {art}
          <h2 id={headingId} className="landing-chapter-title">
            {title}
          </h2>
          <p className="landing-chapter-body">{body}</p>
          {extra}
        </div>
        {visual && (
          <figure ref={figureRef} className="landing-chapter-visual">
            {visual}
          </figure>
        )}
      </div>
    </section>
  );
}
