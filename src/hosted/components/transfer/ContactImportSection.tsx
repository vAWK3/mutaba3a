import { useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { ApiError, api, type ContactImportCreated, type ContactImportDecision, type ContactImportKind, type ContactImportMapping, type ContactImportPreview, type ContactImportResult, type HostedProfile } from '../../api/client';
import { useToast } from '../Toast';
import { saveBlobAs } from '../../data/download';
import { IMPORT_FIELDS, notAddedCsv, IMPORT_MAX_BYTES, decisionsOf, fieldOfColumn, mappingReady, suggestedMapping, willWrite, withColumnField } from './importRules';
import '../cheques/cheques.css';

type Step = { at: 'pick' } | { at: 'map'; created: ContactImportCreated } | { at: 'preview'; created: ContactImportCreated; preview: ContactImportPreview } | { at: 'done'; result: ContactImportResult };

/**
 * MUT-2222 (epic MUT-2005, final-w3 = B): Settings › Import from file. Pick customers or suppliers and a CSV or Excel
 * file, check which column fills which field (the server's suggestion is filled in), see what each row would do, then
 * import. A duplicate is written only when the person chooses Create; nothing is written before the last button.
 */
export function ContactImportSection({ profile }: { profile: HostedProfile }) {
  const { t } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<ContactImportKind>('customers');
  const [step, setStep] = useState<Step>({ at: 'pick' });
  const [mapping, setMapping] = useState<ContactImportMapping>({});
  const [chosen, setChosen] = useState<Record<number, ContactImportDecision>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = (e: unknown) => setError(e instanceof ApiError && e.code === 'PAYLOAD_TOO_LARGE' ? 'hosted.transfer.import.tooLarge' : e instanceof ApiError && e.code === 'NETWORK' ? 'hosted.transfer.errors.network' : 'hosted.transfer.import.failed');
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const upload = (file: File | undefined) => {
    if (!file) return;
    if (file.size > IMPORT_MAX_BYTES) return setError('hosted.transfer.import.tooLarge');
    void run(async () => {
      const created = await api.createContactImport(profile.id, kind, file);
      setMapping(suggestedMapping(created.columns, kind));
      setChosen({});
      setStep({ at: 'map', created });
    });
  };

  const preview = (created: ContactImportCreated) =>
    run(async () => {
      const result = await api.previewContactImport(profile.id, created.importId, mapping);
      setChosen({});
      setStep({ at: 'preview', created, preview: result });
    });

  const commit = (created: ContactImportCreated, previewed: ContactImportPreview) =>
    run(async () => {
      const result = await api.commitContactImport(profile.id, created.importId, mapping, decisionsOf(previewed, chosen));
      setStep({ at: 'done', result });
      showToast(tp('hosted.transfer.import.imported', result.counts.created + result.counts.merged), { tone: 'info' });
    });

  const restart = () => {
    setStep({ at: 'pick' });
    setMapping({});
    setChosen({});
    setError(null);
    if (input.current) input.current.value = '';
  };

  return (
    <section className="hp-cheque-block" data-testid="contact-import">
      <h3>{t('hosted.transfer.import.title')}</h3>
      {step.at === 'pick' && (
        <>
          <div className="hp-cheque-actions" role="radiogroup" aria-label={t('hosted.transfer.import.kind')}>
            {(['customers', 'suppliers'] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} className="hp-cheque-chip" data-testid={`import-kind-${k}`} onClick={() => setKind(k)}>
                {t(`hosted.transfer.import.${k}`)}
              </button>
            ))}
          </div>
          <input ref={input} type="file" hidden accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => upload(event.target.files?.[0])} data-testid="import-file" />
          <p className="hp-cheque-detail">{t('hosted.transfer.import.fileTypes')}</p>
          <Button type="button" disabled={busy} aria-busy={busy} onClick={() => input.current?.click()} data-testid="import-choose">
            {busy ? t('common.saving') : t('hosted.transfer.import.choose')}
          </Button>
        </>
      )}
      {step.at === 'map' && (
        <>
          <p className="hp-cheque-detail">{t('hosted.transfer.import.rows', { count: step.created.rowCount })}</p>
          <table className="hp-table" aria-label={t('hosted.transfer.import.columns')}>
            <thead>
              <tr>
                <th>{t('hosted.transfer.import.column')}</th>
                <th>{t('hosted.transfer.import.fills')}</th>
              </tr>
            </thead>
            <tbody>
              {step.created.columns.map((column) => (
                <tr key={column.index}>
                  <td>
                    <span dir="auto">{column.header || '—'}</span>
                    <div className="hp-cheque-detail" dir="auto">
                      {column.sample.join(' · ')}
                    </div>
                  </td>
                  <td>
                    <select className="input" aria-label={column.header || String(column.index + 1)} value={fieldOfColumn(mapping, column.index)} onChange={(event) => setMapping((m) => withColumnField(m, column.index, event.target.value as never))} data-testid={`import-column-${column.index}`}>
                      <option value="">{t('hosted.transfer.import.skipColumn')}</option>
                      {IMPORT_FIELDS[kind].map((f) => (
                        <option key={f} value={f}>
                          {t(`hosted.transfer.import.field.${f}`)}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!mappingReady(mapping) && <p className="form-error">{t('hosted.transfer.import.nameNeeded')}</p>}
          <div className="hp-empty-actions">
            <Button type="button" variant="secondary" onClick={restart}>
              {t('common.cancel')}
            </Button>
            <Button type="button" disabled={busy || !mappingReady(mapping)} aria-busy={busy} onClick={() => void preview(step.created)} data-testid="import-preview">
              {t('hosted.transfer.import.check')}
            </Button>
          </div>
        </>
      )}
      {step.at === 'preview' && (
        <>
          <p data-testid="import-counts">{t('hosted.transfer.import.counts', { create: step.preview.counts.create, duplicate: step.preview.counts.duplicate + step.preview.counts.duplicate_in_file, invalid: step.preview.counts.invalid })}</p>
          <ul className="hp-cheque-lines">
            {step.preview.rows
              .filter((r) => r.outcome !== 'create')
              .map((row) => (
                <li key={row.rowIndex} className="hp-cheque-line" data-testid={`import-row-${row.rowIndex}`}>
                  <span dir="auto">{row.name ?? t('hosted.transfer.import.rowN', { n: row.rowIndex + 1 })}</span>
                  <span className="hp-cheque-detail"> {t(`hosted.transfer.import.outcome.${row.outcome}`, { n: (row.ofRow ?? 0) + 1 })}</span>
                  {row.outcome === 'duplicate' && (
                    <select className="input" aria-label={row.name ?? String(row.rowIndex + 1)} value={chosen[row.rowIndex] ?? 'skip'} onChange={(event) => setChosen((c) => ({ ...c, [row.rowIndex]: event.target.value as ContactImportDecision }))} data-testid={`import-decision-${row.rowIndex}`}>
                      <option value="skip">{t('hosted.transfer.import.decision.skip')}</option>
                      <option value="create">{t('hosted.transfer.import.decision.create')}</option>
                      {kind === 'customers' && <option value="merge_empty_fields">{t('hosted.transfer.import.decision.merge')}</option>}
                    </select>
                  )}
                </li>
              ))}
          </ul>
          <div className="hp-empty-actions">
            <Button type="button" variant="secondary" onClick={() => setStep({ at: 'map', created: step.created })}>
              {t('hosted.transfer.import.back')}
            </Button>
            <Button type="button" disabled={busy || willWrite(step.preview, chosen) + Object.values(chosen).filter((d) => d === 'merge_empty_fields').length === 0} aria-busy={busy} onClick={() => void commit(step.created, step.preview)} data-testid="import-commit">
              {tp('hosted.transfer.import.run', willWrite(step.preview, chosen))}
            </Button>
          </div>
        </>
      )}
      {step.at === 'done' && (
        <>
          <p data-testid="import-result">{t('hosted.transfer.import.result', { created: step.result.counts.created, merged: step.result.counts.merged, skipped: step.result.counts.skipped, refused: step.result.counts.refused })}</p>
          {step.result.notAdded && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => saveBlobAs(new Blob([notAddedCsv(step.result.notAdded!, t('hosted.transfer.import.reason'))], { type: 'text/csv;charset=utf-8' }), `${kind}-not-added.csv`)}
              data-testid="import-download-not-added"
            >
              {t('hosted.transfer.import.downloadNotAdded')}
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={restart}>
            {t('hosted.transfer.import.another')}
          </Button>
        </>
      )}
      {error && (
        <p className="form-error" role="alert">
          {t(error)}
        </p>
      )}
    </section>
  );
}
