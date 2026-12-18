import { renderSVG } from 'uqr';
import type { Node } from './layout.js';
import type { PdfViewModel } from './model.js';

/**
 * MUT-2017 (ADR-673): the iQR as a QR on page 1: error correction M, a two-module quiet zone, no label or caption. It sits
 * in the flow, in a row of its own at the end side of the page (the right in English, the left in Arabic and Hebrew), right
 * under the first block of the look, so nothing can overlap it, in either look and every language. Later pages carry none.
 */
export const IQR_SIZE = 62;

export function iqrNode(vm: Pick<PdfViewModel, 'iqr' | 'rtl'>): Node | null {
  if (!vm.iqr) return null;
  const qr = { width: IQR_SIZE, svg: renderSVG(vm.iqr, { ecc: 'M', border: 2 }) };
  const spacer = { width: '*', text: '' };
  return { columns: vm.rtl ? [qr, spacer] : [spacer, qr], columnGap: 0, margin: [0, 4, 0, 0] };
}

/** The content with the iQR row after its first block; unchanged when the document carries none. */
export function withIqr(content: Node[], vm: Pick<PdfViewModel, 'iqr' | 'rtl'>): Node[] {
  const qr = iqrNode(vm);
  return qr ? [...content.slice(0, 1), qr, ...content.slice(1)] : content;
}
