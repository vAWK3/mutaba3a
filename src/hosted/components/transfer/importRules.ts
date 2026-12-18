import type { ContactImportCreated, ContactImportDecision, ContactImportField, ContactImportKind, ContactImportMapping, ContactImportPreview, ContactImportResult } from '../../api/client';

/** MUT-2222 (MUT-2009): the fields a file's column can fill, by kind, in the order the select offers them. */
export const IMPORT_FIELDS: Record<ContactImportKind, readonly ContactImportField[]> = {
  customers: ['name', 'taxId', 'email', 'phone', 'address', 'contactName', 'kind', 'country'],
  suppliers: ['name', 'registrationNo', 'email', 'phone'],
};

/** The server's suggested matching as a mapping; a field is taken by the first column that suggests it. */
export function suggestedMapping(columns: ContactImportCreated['columns'], kind: ContactImportKind): ContactImportMapping {
  const mapping: ContactImportMapping = {};
  for (const column of columns) {
    const field = column.suggested;
    if (field && IMPORT_FIELDS[kind].includes(field) && mapping[field] === undefined) mapping[field] = column.index;
  }
  return mapping;
}

/** One column's chosen field, or '' for none. */
export const fieldOfColumn = (mapping: ContactImportMapping, index: number): ContactImportField | '' => (Object.entries(mapping).find(([, i]) => i === index)?.[0] as ContactImportField | undefined) ?? '';

/** A column takes one field and a field one column: choosing a field moves it off whichever column had it. */
export function withColumnField(mapping: ContactImportMapping, index: number, field: ContactImportField | ''): ContactImportMapping {
  const next: ContactImportMapping = {};
  for (const [key, i] of Object.entries(mapping) as [ContactImportField, number][]) if (i !== index && key !== field) next[key] = i;
  if (field) next[field] = index;
  return next;
}

/** The name column is the one thing a file must carry. */
export const mappingReady = (mapping: ContactImportMapping): boolean => mapping.name !== undefined;

/** The commit's decisions: a duplicate is written only when the person chose Create (the server never creates one on its own). */
export function decisionsOf(preview: ContactImportPreview, chosen: Readonly<Record<number, ContactImportDecision>>): Record<string, ContactImportDecision> {
  const out: Record<string, ContactImportDecision> = {};
  for (const row of preview.rows) if (row.outcome === 'duplicate' && chosen[row.rowIndex]) out[String(row.rowIndex)] = chosen[row.rowIndex]!;
  return out;
}

/** What will be written: new rows plus the duplicates the person chose to create. */
export function willWrite(preview: ContactImportPreview, chosen: Readonly<Record<number, ContactImportDecision>>): number {
  return preview.counts.create + preview.rows.filter((r) => r.outcome === 'duplicate' && chosen[r.rowIndex] && chosen[r.rowIndex] !== 'skip').length;
}

export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;

const csvCell = (value: string): string => {
  // A cell the spreadsheet would read as a formula is written as text.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** MUT-2222: the rows not added as a CSV the person can fix and import again: the file's own header and cells, then why. */
export function notAddedCsv(notAdded: NonNullable<ContactImportResult['notAdded']>, reasonHeader: string): string {
  const line = (cells: readonly string[]) => cells.map(csvCell).join(',');
  const body = notAdded.rows.map((r) => line([...r.cells, r.reason ?? r.result]));
  return `\uFEFF${[line([...notAdded.header, reasonHeader]), ...body].join('\r\n')}\r\n`;
}
