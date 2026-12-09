import type { ReactNode } from 'react';

/**
 * MUT-1589 (layout B): the document is the page. The rail (what it is, its state, its facts) comes first in the DOM, so
 * keyboard and screen readers reach the state before the pages; from 760 px the PDF sits in the first column and the
 * rail beside it, sticky. Below 760 px one column, rail first (styles: `.hp-issued-doc-*` in hosted.css).
 */
export function IssuedDocumentLayout({ rail, main }: { rail: ReactNode; main: ReactNode }) {
  return (
    <div className="hp-issued-doc-layout">
      <div className="hp-issued-doc-rail">{rail}</div>
      <div className="hp-issued-doc-main">{main}</div>
    </div>
  );
}
