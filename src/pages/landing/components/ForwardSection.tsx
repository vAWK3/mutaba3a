import { useRef } from 'react';
import { useDirection, useT } from '../../../lib/i18n';
import { useInView } from '../../../hooks/useInView';
import { useMediaQuery } from '../../../lib/motion/mediaQuery';
import { RECEIPTS_ADDRESS } from '../../../lib/receiptsAddress';
import { ForwardScene } from './ForwardScene';

/** The phone width where the art swaps from its 1600x1000 composition to the 800x800 one (D4). */
const SQUARE_ART_QUERY = '(max-width: 640px)';

/**
 * "Just forward." (epic MUT-1067, MUT-1080): the receipts-by-email block. Only the signed-off line and the address,
 * with the art; no supporting sentence (the copy deck's marketing slots are not signed off). It shows only while the
 * portal's door says receipts by email is open to every paid account (`emailReceipts`, launch stage 3), so shipping
 * the website earlier advertises nothing.
 */
export function ForwardSection() {
  const t = useT();
  const rtl = useDirection() === 'rtl';
  const square = useMediaQuery(SQUARE_ART_QUERY);
  const artRef = useRef<HTMLDivElement>(null);
  const seen = useInView(artRef, { once: true, threshold: 0.4 }) === true;
  return (
    <section data-part="chapter-forward" aria-labelledby="chapter-forward-title" className="landing-section landing-forward">
      <div className="landing-container landing-forward-layout">
        <div className="landing-forward-copy">
          <h2 id="chapter-forward-title" className="landing-chapter-title">
            {t('landing.chapters.forward.title')}
          </h2>
          <span className="landing-chip landing-chip--info">{t('landing.chapters.forward.chip')}</span>
          <p className="landing-forward-address" dir="ltr">
            {RECEIPTS_ADDRESS}
          </p>
        </div>
        <div ref={artRef} className="landing-forward-art">
          <ForwardScene layout={square ? 'square' : 'wide'} rtl={rtl} play={seen} />
        </div>
      </div>
    </section>
  );
}
