import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { zipRecordsArchive } from '../recordsArchive.js';
import { readBytes } from './helpers/decodeArchive.js';

/**
 * MUT-287 eng review R2 (D3): "Download my records" is a zip holding records.json and one binary entry per receipt
 * file, so a large download has no text-size ceiling.
 */
describe('records archive', () => {
  it('is a zip of records.json plus each receipt file as its own binary entry', async () => {
    const key = 'org/o1/expense-receipts/r1';
    const PDF = '%PDF-1.7 ink receipt';

    const archive = await zipRecordsArchive({ recordsJson: '{"kind":"mutaba3a-local-records"}', files: [{ key, bytes: new TextEncoder().encode(PDF).buffer as ArrayBuffer }] });
    const zip = await JSZip.loadAsync(await readBytes(archive));

    expect(archive.type).toBe('application/zip');
    expect(Object.keys(zip.files).filter((name) => !zip.files[name]!.dir).sort()).toEqual(['receipts/' + key, 'records.json'].sort());
    expect(await zip.file(`receipts/${key}`)!.async('string')).toBe(PDF);
    expect(JSON.parse(await zip.file('records.json')!.async('string')).kind).toBe('mutaba3a-local-records');
  });
});
