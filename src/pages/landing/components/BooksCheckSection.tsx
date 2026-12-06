import { useDirection, useT } from '../../../lib/i18n';
import hero from '../../../../assets/illustrations/source/books-check-hero.svg';
import heroDark from '../../../../assets/illustrations/source/books-check-hero-dark.svg';
import heroRtl from '../../../../assets/illustrations/source/books-check-hero-rtl.svg';
import heroRtlDark from '../../../../assets/illustrations/source/books-check-hero-rtl-dark.svg';

/** The four things the check finds, in the copy deck's order (MUT-1056 §2): labels, never sentences. */
const FINDS = ['copies', 'match', 'noReceipt', 'small'] as const;

/**
 * The Books check block (epic MUT-1055, MUT-1064): the signed-off headline and promise line, the four things it finds
 * and the plan chip, beside the hero art. No button and no explainer sentence. It shows only while the server says the
 * books check is published (`booksCheck` on GET /v1/self-service: BOOKS_CHECK with BOOKS_CHECK_PUBLIC), so shipping
 * the website earlier advertises nothing. The art is the delivered plain file (MUT-1058): composed per reading
 * direction, with its own dark palette because the website cannot resolve tokens inside an <img>.
 */
export function BooksCheckSection() {
  const t = useT();
  const rtl = useDirection() === 'rtl';
  return (
    <section data-part="chapter-books-check" aria-labelledby="chapter-books-check-title" className="landing-section landing-books-check">
      <div className="landing-container landing-books-check-layout">
        <div className="landing-books-check-copy">
          <p className="landing-books-check-kicker">
            <span>{t('landing.chapters.booksCheck.kicker')}</span>
            <span className="landing-chip landing-chip--info">{t('landing.chapters.booksCheck.chip')}</span>
          </p>
          <h2 id="chapter-books-check-title" className="landing-chapter-title">
            {t('landing.chapters.booksCheck.title')}
          </h2>
          <p className="landing-books-check-line">{t('landing.chapters.booksCheck.line')}</p>
          <ul className="landing-books-check-finds">
            {FINDS.map((id) => (
              <li key={id}>{t(`landing.chapters.booksCheck.finds.${id}`)}</li>
            ))}
          </ul>
        </div>
        <div className="landing-books-check-art" aria-hidden="true">
          <img className="landing-books-check-art-light" src={rtl ? heroRtl : hero} alt="" width={560} height={420} loading="lazy" decoding="async" />
          <img className="landing-books-check-art-dark" src={rtl ? heroRtlDark : heroDark} alt="" width={560} height={420} loading="lazy" decoding="async" />
        </div>
      </div>
    </section>
  );
}
