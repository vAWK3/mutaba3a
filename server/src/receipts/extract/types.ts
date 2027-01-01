/** MUT-441: one line the OCR service read: its text, how sure it was (0..1), where it sits ([x0, y0, x1, y1], y down), and its script when known. */
export interface OcrLine {
  text: string;
  conf: number;
  box: readonly [number, number, number, number];
  script?: 'arab' | 'hebr' | 'latn';
  /** MUT-791: the PDF page (1-based) the line was read on; absent from an older OCR service. */
  page?: number | undefined;
}

/** What the extractor reads: a PDF's text layer when it has one (exact, no OCR), else the OCR lines. */
export interface ExtractInput {
  lines?: readonly OcrLine[] | undefined;
  pdfText?: string | null | undefined;
  /** MUT-557 (D6): the QR payloads the OCR service decoded; never logged. */
  qr?: readonly string[] | undefined;
}

/** One box of a row, normalised, with the reader's confidence in it (MUT-504). */
export interface RowPart {
  text: string;
  folded: string;
  conf: number;
  /** MUT-591: its left and right edges on the page, when the reader placed it: which column it is in. */
  x?: readonly [number, number];
}

/** One row of the receipt in reading order, normalised, with the least confidence among its segments. */
export interface Row {
  text: string;
  /** `text` folded for keyword matching (lower case, Arabic letter variants folded). */
  folded: string;
  conf: number;
  /** Its boxes in reading order (MUT-504): a field takes the confidence of the box it was read from, not the row's worst. */
  parts: readonly RowPart[];
}
