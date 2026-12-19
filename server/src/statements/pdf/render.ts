import type { BrandPageLayout } from '../../repositories/ports.js';
import { printPdf } from '../../pdf/print.js';
import { layoutStatement } from './layout.js';
import { statementViewModel, type StatementPdfInput } from './model.js';

/**
 * MUT-665: a client statement as a PDF, through MUT-640's printer (two renders at a time). Computed per request and
 * never stored. Hosted only: the signed-out portal's local app has no pdfmake.
 */
export type StatementPdfRenderer = (input: StatementPdfInput, pageLayout?: BrandPageLayout | null) => Promise<Buffer>;

/** MUT-2299 (ADR-700): `pageLayout` is the profile's current layout (read per request, never stored); null or absent prints today's statement. */
export const renderStatementPdf: StatementPdfRenderer = (input, pageLayout = null) => printPdf(layoutStatement(statementViewModel(input), pageLayout));
