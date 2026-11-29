import type { ReactNode } from 'react';
import { useT } from '../../../lib/i18n';
import { LandingScene } from './LandingScene';
import { BillsMock, ClientStatementMock, StatementImportMock } from './mocks';

const SOON_ITEMS: readonly { id: string; visual: ReactNode }[] = [
  { id: 'bills', visual: <BillsMock /> },
  { id: 'bankStatement', visual: <StatementImportMock /> },
  { id: 'clientStatements', visual: <ClientStatementMock /> },
];

/**
 * What is coming (2026-11 refresh): three things that are built but not released, each tagged Soon so none reads as
 * live. The three items are listed here, in page order, and nowhere else; a released one moves to a chapter.
 */
export function SoonSection() {
  const t = useT();
  return (
    <section data-part="soon" aria-labelledby="soon-title" className="landing-section landing-soon">
      <div className="landing-container">
        <div className="landing-soon-top">
          <LandingScene name="soon" size={80} />
          <h2 id="soon-title" className="landing-soon-heading">
            {t('landing.soon.title')}
          </h2>
        </div>
        <ul className="landing-soon-grid">
          {SOON_ITEMS.map(({ id, visual }) => (
            <li key={id} className="landing-soon-card">
              <div className="landing-soon-head">
                <h3 className="landing-soon-title">{t(`landing.soon.${id}.title`)}</h3>
                <span className="landing-chip landing-chip--info">{t('landing.soon.tag')}</span>
              </div>
              <p className="landing-soon-body">{t(`landing.soon.${id}.body`)}</p>
              <div className="landing-soon-visual">{visual}</div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
