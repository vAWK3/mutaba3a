/**
 * MUT-2106 (epic MUT-2105, ADR-700 d2): page geometry in PDF points. Pure: the layout core imports nothing from routes,
 * stores or issuing (a test checks it), so the statements (MUT-2299) and the Documents add-on (MUT-2108) share it.
 */

export type PageSize = 'A4' | 'LETTER';

/** Width × height in pt, as pdfmake draws them. */
export const PAGE_SIZES: Readonly<Record<PageSize, readonly [number, number]>> = Object.freeze({ A4: [595.28, 841.89], LETTER: [612, 792] });

/** Points per centimetre (72 pt to the inch, 2.54 cm to the inch). */
export const PT_PER_CM = 72 / 2.54;

export const cmToPt = (cm: number): number => cm * PT_PER_CM;
export const ptToCm = (pt: number): number => pt / PT_PER_CM;
