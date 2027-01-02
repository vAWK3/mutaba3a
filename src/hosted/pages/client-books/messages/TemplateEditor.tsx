import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button } from '../../../../components/ui/Button';
import { useLanguage } from '../../../../lib/i18n/core';
import { hebrewUiEnabled } from '../../../../lib/i18n/languages';
import { ApiError, type MessageLocale, type MessageVariable } from '../../../api/client';
import { trackAccountantMessage } from '../../../analytics/accountantMessageAnalytics';
import { Drawer } from '../../../components/Drawer';
import { useToast } from '../../../components/Toast';
import { useClientBooks } from '../../../data/clientBooksQueries';
import { useMessageTemplates, useSaveMessageTemplate, useSendMessageTest } from '../../../data/accountantMessageQueries';
import { formatInstant } from '../../../format/dates';
import { BODY_MAX, bodiesOf, fromDisplay, insertAt, localesOffered, MESSAGE_LOCALES, toDisplay } from './messageRules';
import { MessagePreview } from './MessagePreview';
import { LangTextarea } from './LangTextarea';
import { VariableChips } from './VariableChips';
import { useShownName } from '../../../data/businessName';

type Failure = 'save' | 'stale' | 'amount' | 'long' | null;

const emptyTexts = (): Record<MessageLocale, string> => ({ ar: '', en: '', he: '' });

/**
 * MUT-982 (design A): a template's editor, in the desk drawer (`?template=<id>` or `new`). Language tabs, a plain textarea
 * that shows variables as `[اسم العميل]` (the save sends tokens), chips that insert at the caret, and a live preview for a
 * client the accountant picks. A save adds a version (PATCH with If-Match); a stale one says so and reloads.
 */
export function TemplateEditor({ id, onClose, onSaved }: { id: string | 'new'; onClose: () => void; onSaved: (id: string) => void }) {
  const bizName = useShownName();
  const { t, language } = useLanguage();
  const labelOf = (variable: MessageVariable) => t(`hosted.msg.var.${variable}`);
  const templates = useMessageTemplates();
  const books = useClientBooks();
  const save = useSaveMessageTemplate();
  const sendTest = useSendMessageTest();
  const toast = useToast();
  const template = id === 'new' ? null : templates.data?.items.find((item) => item.id === id) ?? null;
  const nameId = useId();
  const bodyId = useId();
  const clientId = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);

  const [name, setName] = useState('');
  const [texts, setTexts] = useState<Record<MessageLocale, string>>(emptyTexts);
  const [active, setActive] = useState<MessageLocale>(language === 'he' && hebrewUiEnabled() ? 'he' : language === 'en' ? 'en' : 'ar');
  const [previewFor, setPreviewFor] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure>(null);
  const [savedAt, setSavedAt] = useState(false);
  const loaded = useRef<string | null>(null);

  // The template's text goes into the fields once per template version; typing is never overwritten by a background refetch.
  const loadKey = template ? `${template.id}:${template.version}` : id === 'new' ? 'new' : null;
  useEffect(() => {
    if (loadKey === null || loaded.current === loadKey) return;
    loaded.current = loadKey;
    setName(template?.name ?? '');
    setTexts({
      ar: toDisplay(template?.bodies.ar ?? '', labelOf),
      en: toDisplay(template?.bodies.en ?? '', labelOf),
      he: toDisplay(template?.bodies.he ?? '', labelOf),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- labelOf follows the language; the load is keyed by the template version
  }, [loadKey]);

  useEffect(() => {
    if (caret.current !== null && area.current) {
      area.current.focus();
      area.current.setSelectionRange(caret.current, caret.current);
      caret.current = null;
    }
  }, [texts]);

  const readable = useMemo(() => (books.data?.items ?? []).filter((book) => book.status === 'active' && !book.needsPlan), [books.data]);
  const locales = useMemo(() => {
    const offered = localesOffered(hebrewUiEnabled());
    return MESSAGE_LOCALES.filter((locale) => offered.includes(locale) || Boolean(template?.bodies[locale]));
  }, [template]);

  const tokens = useMemo(() => {
    const out = emptyTexts();
    for (const locale of MESSAGE_LOCALES) out[locale] = fromDisplay(texts[locale], labelOf);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- labelOf follows the language
  }, [texts, language]);
  const bodies = bodiesOf(tokens);
  const tooLong = MESSAGE_LOCALES.some((locale) => tokens[locale].length > BODY_MAX);
  const canSave = name.trim() !== '' && Object.keys(bodies).length > 0 && !tooLong;

  const onInsert = (variable: MessageVariable) => {
    const field = area.current;
    const start = field?.selectionStart ?? texts[active].length;
    const end = field?.selectionEnd ?? start;
    const next = insertAt(texts[active], start, end, `[${labelOf(variable)}]`);
    caret.current = next.caret;
    setTexts((current) => ({ ...current, [active]: next.text }));
    setSavedAt(false);
  };

  const submit = async () => {
    setFailure(null);
    setSavedAt(false);
    try {
      const saved = await save.mutateAsync({ id: template?.id ?? null, version: template?.currentVersion ?? 0, name: name.trim(), bodies });
      trackAccountantMessage('acct_msg_template_saved', { from_starter: saved.copiedFromStarter !== null });
      loaded.current = `${saved.id}:${saved.version}`;
      setSavedAt(true);
      if (!template) onSaved(saved.id);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) setFailure('stale');
      else if (error instanceof ApiError && error.code === 'AMOUNT_NOT_ALLOWED') setFailure('amount');
      else setFailure('save');
    }
  };

  const testText = bodies[active] ?? '';
  const onTest = async () => {
    if (!previewFor || !testText) return;
    try {
      await sendTest.mutateAsync({ profileId: previewFor, locale: active, bodies: { [active]: testText } });
      trackAccountantMessage('acct_msg_test_sent');
      toast(t('hosted.msg.ed.testSent'), { tone: 'info' });
    } catch {
      toast(t('hosted.msg.ed.testFailed'));
    }
  };

  const reload = async () => {
    loaded.current = null;
    setFailure(null);
    await templates.refetch();
  };

  const missing = id !== 'new' && !template && !templates.isPending;
  const banner = failure === 'stale' ? t('hosted.msg.ed.stale') : failure === 'amount' ? t('hosted.msg.ed.noAmounts') : failure === 'save' ? t('hosted.msg.ed.failed') : tooLong ? t('hosted.msg.ed.tooLong') : null;

  const footer = (
    <div className="drawer-footer-right">
      {failure === 'stale' && (
        <Button type="button" variant="secondary" onClick={() => void reload()}>
          {t('hosted.msg.ed.reload')}
        </Button>
      )}
      <Button type="button" onClick={() => void submit()} isLoading={save.isPending} disabled={!canSave || failure === 'stale'} keepLabelWhileLoading>
        {t('hosted.msg.ed.save')}
      </Button>
    </div>
  );

  return (
    <Drawer title={template?.name || t('hosted.msg.tpl.new')} onClose={onClose} closeLabel={t('common.close')} footer={missing ? undefined : footer}>
      {banner && (
        <div className="hp-banner hp-banner-error" role="alert">
          <span>{banner}</span>
        </div>
      )}
      {missing ? (
        <p className="hp-muted">{t('hosted.msg.tpl.loadFailed')}</p>
      ) : (
        <>
          <div className="form-group">
            <label className="form-label" htmlFor={nameId}>
              {t('hosted.msg.ed.name')}
            </label>
            <input id={nameId} className="input" value={name} maxLength={80} dir="auto" onChange={(event) => setName(event.target.value)} />
            {template && (
              <p className="hp-muted" data-testid="msg-version">
                {t('hosted.msg.tpl.version', { n: template.version })} · {t('hosted.msg.tpl.edited', { date: formatInstant(template.updatedAt, language) })}
              </p>
            )}
          </div>
          <div className="hp-tabs" role="tablist" aria-label={t('hosted.msg.title')}>
            {locales.map((locale) => (
              <button key={locale} type="button" role="tab" className="hp-tab press" aria-selected={active === locale} onClick={() => setActive(locale)} data-testid={`msg-lang-${locale}`}>
                {t(`hosted.msg.lang.${locale}`)}
              </button>
            ))}
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor={bodyId}>
              {t('hosted.msg.ed.body')}
            </label>
            <LangTextarea
              id={bodyId}
              ref={area}
              className="input hp-msg-body"
              rows={6}
              lang={active}
              value={texts[active]}
              onChange={(event) => {
                setTexts((current) => ({ ...current, [active]: event.target.value }));
                setSavedAt(false);
              }}
            />
            <VariableChips onInsert={onInsert} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor={clientId}>
              {t('hosted.msg.ed.previewFor')}
            </label>
            <select id={clientId} className="input" value={previewFor ?? ''} onChange={(event) => setPreviewFor(event.target.value || null)}>
              <option value="">{t('hosted.msg.ed.noClient')}</option>
              {readable.map((book) => (
                <option key={book.profileId} value={book.profileId}>
                  {bizName(book)}
                </option>
              ))}
            </select>
            <MessagePreview profileId={previewFor} locale={active} bodies={bodies} />
            <Button type="button" variant="secondary" onClick={() => void onTest()} isLoading={sendTest.isPending} disabled={!previewFor || !testText || tooLong} keepLabelWhileLoading data-testid="msg-test-send">
              {t('hosted.msg.ed.sendTest')}
            </Button>
          </div>
          {savedAt && (
            <p role="status" className="hp-muted">
              {t('hosted.msg.ed.saved')}
            </p>
          )}
        </>
      )}
    </Drawer>
  );
}
