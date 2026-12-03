import { useState } from 'react';
import { Button } from '../../../../components/ui/Button';
import { useLanguage } from '../../../../lib/i18n/core';
import { InPlaceConfirm } from '../../../components/InPlaceConfirm';
import { QueryView, Skeleton } from '../../../components/QueryView';
import { Scene } from '../../../components/Scene';
import { useArchiveMessageTemplate, useCopyMessageStarter, useMessageStarters, useMessageTemplates } from '../../../data/accountantMessageQueries';
import { formatInstant } from '../../../format/dates';
import type { MessageLocale } from '../../../api/client';

type Part = 'mine' | 'ready';

/**
 * MUT-982 (design A): the desk's Messages › Templates. My templates and Ready-made. A ready-made one is Used (straight
 * into Send) or Copied into mine and opened in the editor; mine can be edited, Used or archived (a confirm in the row).
 */
export function TemplatesPanel({ onEdit, onUse, onNew }: { onEdit: (id: string) => void; onUse: (ref: string) => void; onNew: () => void }) {
  const { t, language } = useLanguage();
  const [part, setPart] = useState<Part>('mine');
  const templates = useMessageTemplates();
  const starters = useMessageStarters();
  const copy = useCopyMessageStarter();
  const archive = useArchiveMessageTemplate();
  const [archiving, setArchiving] = useState<string | null>(null);
  const [failed, setFailed] = useState<'archive' | null>(null);
  const locale = language as MessageLocale;

  const copyStarter = async (key: string) => {
    const made = await copy.mutateAsync({ key });
    onEdit(made.id);
  };

  return (
    <div className="hp-msg-templates">
      <div className="hp-tabs" role="tablist" aria-label={t('hosted.msg.tabs.templates')}>
        {(['mine', 'ready'] as const).map((key) => (
          <button key={key} type="button" role="tab" className="hp-tab press" aria-selected={part === key} onClick={() => setPart(key)} data-testid={`msg-part-${key}`}>
            {t(`hosted.msg.tpl.${key}`)}
          </button>
        ))}
        {part === 'mine' && (
          <Button type="button" size="sm" variant="secondary" onClick={onNew} data-testid="msg-new-template">
            {t('hosted.msg.tpl.new')}
          </Button>
        )}
      </div>
      {failed && (
        <div className="hp-banner hp-banner-error" role="alert">
          <span>{t('hosted.msg.tpl.archiveFailed')}</span>
        </div>
      )}
      {part === 'mine' ? (
        <QueryView queries={[templates]} data={templates.data} loading={<Skeleton rows={3} />} isEmpty={(data) => data.items.length === 0} empty={<MineEmpty onCopy={() => setPart('ready')} />}>
          {(data) => (
            <ul className="hp-msg-list">
              {data.items.map((item) => (
                <li key={item.id} className="hp-msg-row" data-testid="msg-template-row">
                  <button type="button" className="hp-msg-row-main" onClick={() => onEdit(item.id)}>
                    <span className="hp-msg-row-name" dir="auto">
                      {item.name}
                    </span>
                    <span className="hp-muted">{formatInstant(item.updatedAt, language)}</span>
                  </button>
                  {archiving === item.id ? (
                    <InPlaceConfirm
                      appearance="row"
                      message={t('hosted.msg.tpl.archiveConfirm')}
                      cancelLabel={t('common.cancel')}
                      confirmLabel={t('hosted.msg.tpl.archive')}
                      busy={archive.isPending}
                      onCancel={() => setArchiving(null)}
                      onConfirm={() => {
                        setFailed(null);
                        archive.mutate(item.id, { onSuccess: () => setArchiving(null), onError: () => (setArchiving(null), setFailed('archive')) });
                      }}
                    />
                  ) : (
                    <span className="hp-msg-row-actions">
                      <Button type="button" size="sm" onClick={() => onUse(item.id)}>
                        {t('hosted.msg.tpl.use')}
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setArchiving(item.id)}>
                        {t('hosted.msg.tpl.archive')}
                      </Button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </QueryView>
      ) : (
        <QueryView queries={[starters]} data={starters.data} loading={<Skeleton rows={3} />}>
          {(data) => (
            <ul className="hp-msg-list">
              {data.items.map((item) => (
                <li key={item.key} className="hp-msg-row" data-testid="msg-starter-row">
                  <div className="hp-msg-row-main">
                    <span className="hp-msg-row-name" dir="auto">
                      {item.name[locale]}
                    </span>
                    <span className="hp-muted hp-msg-snippet" dir="auto">
                      {item.bodies[locale]}
                    </span>
                  </div>
                  <span className="hp-msg-row-actions">
                    <Button type="button" size="sm" onClick={() => onUse(`starter:${item.key}`)}>
                      {t('hosted.msg.tpl.use')}
                    </Button>
                    <Button type="button" size="sm" variant="secondary" isLoading={copy.isPending && copy.variables?.key === item.key} onClick={() => void copyStarter(item.key)}>
                      {t('hosted.msg.tpl.copy')}
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </QueryView>
      )}
    </div>
  );
}

function MineEmpty({ onCopy }: { onCopy: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="hp-msg-empty">
      <Scene name="client-books-empty" size={96} />
      <p>{t('hosted.msg.tpl.empty')}</p>
      <Button type="button" variant="secondary" onClick={onCopy}>
        {t('hosted.msg.tpl.copyReady')}
      </Button>
    </div>
  );
}
