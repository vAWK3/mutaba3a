import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AddIcon, ErrorIcon, OverflowIcon } from '../../../../components/icons/generated';
import { Button } from '../../../../components/ui/Button';
import { useLanguage } from '../../../../lib/i18n/core';
import { FLASH_MS } from '../../../../lib/savedFlashStore';
import { ApiError, type HostedProfile, type IssuedDocument, type IssuedDocumentNote } from '../../../api/client';
import { trackDocumentNoteAdded, trackDocumentNoteDeleted, trackDocumentNoteEdited, noteAuthorKind } from '../../../analytics/documentHistory';
import { useAttemptKey } from '../../../data/attemptKey';
import { useAddDocumentNote, useDeleteDocumentNote, useDocumentNotes, useEditDocumentNote, useRestoreDocumentNote } from '../../../data/documentHistoryQueries';
import { issuedKey } from '../../../data/issuedQueries';
import { MoreActionsMenu } from '../../../components/MoreActionsMenu';
import { useToast } from '../../../components/Toast';
import { clockOf, dayLabelOf, NOTE_COUNTER_FROM, NOTE_MAX, without } from './documentLog';

/** How long a deleted note takes to collapse before it is let go (the shipped toggle duration). */
const COLLAPSE_MS = 220;
/** The saved announcement is cleared after this, so the next save is announced again. */
const ANNOUNCE_MS = 1500;
/** A save that takes longer than this shows its busy state; a quick one never flickers (R9). */
const BUSY_AFTER_MS = 300;

/**
 * MUT-1909 (epic MUT-1586, layout A): the internal notes, always open above the History row. Oldest first, a field in
 * place (Enter is a new line, Ctrl or ⌘ + Enter saves, Escape closes and keeps the draft, Cancel drops it), the author's
 * own notes carry the only overflow, and a delete collapses with an Undo toast. Never printed, sent or shared (server).
 */
export function DocumentNotes({ profile, doc }: { profile: HostedProfile; doc: IssuedDocument }) {
  const { t, language } = useLanguage();
  const toast = useToast();
  const queryClient = useQueryClient();
  const notes = useDocumentNotes(profile.id, doc.id);
  const add = useAddDocumentNote(profile.id, doc.id);
  const edit = useEditDocumentNote(profile.id, doc.id);
  const remove = useDeleteDocumentNote(profile.id, doc.id);
  const restore = useRestoreDocumentNote(profile.id, doc.id);
  const attempt = useAttemptKey();

  /** Which field is open: a new note (`id` null) or one being edited. */
  const [composer, setComposer] = useState<{ id: string | null } | null>(null);
  const [addDraft, setAddDraft] = useState('');
  const [editDrafts, setEditDrafts] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const [slow, setSlow] = useState(false);
  const [flashId, setFlashId] = useState<string | null>(null);
  /** Notes that are collapsing out: kept on screen for the motion although the list no longer holds them. */
  const [leaving, setLeaving] = useState<Record<string, IssuedDocumentNote>>({});
  const [announce, setAnnounce] = useState('');
  const timers = useRef<number[]>([]);
  const area = useRef<HTMLTextAreaElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((id) => window.clearTimeout(id));
  }, []);
  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };
  useEffect(() => {
    if (composer) area.current?.focus();
  }, [composer]);

  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  const items = notes.data?.items ?? [];
  const listed = [...items, ...Object.values(leaving).filter((n) => !items.some((i) => i.id === n.id))].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const editing = composer?.id ?? null;
  const draft = editing === null ? addDraft : (editDrafts[editing] ?? '');
  const setDraft = (value: string) => (editing === null ? setAddDraft(value) : setEditDrafts((d) => ({ ...d, [editing]: value })));
  const remaining = NOTE_MAX - draft.length;
  const over = remaining < 0;
  const saving = add.isPending || edit.isPending;
  const canSave = draft.trim().length > 0 && !over && online && !saving;

  const flash = (id: string) => {
    setFlashId(id);
    later(() => setFlashId(null), FLASH_MS);
  };
  const closeComposer = () => {
    setComposer(null);
    setFailed(false);
    window.requestAnimationFrame(() => addButton.current?.focus());
  };
  const fail = (error: unknown) => {
    setFailed(true);
    if (error instanceof ApiError && error.status === 404) void queryClient.invalidateQueries({ queryKey: issuedKey(profile.id, 'doc', doc.id) });
  };

  const save = () => {
    if (!canSave || !composer) return;
    const body = draft.trim();
    setFailed(false);
    const busy = window.setTimeout(() => setSlow(true), BUSY_AFTER_MS);
    const settled = () => {
      window.clearTimeout(busy);
      setSlow(false);
    };
    if (composer.id === null) {
      add.mutate(
        { body, key: attempt.keyFor({ body }) },
        {
          onSuccess: (note) => {
            settled();
            attempt.succeeded();
            setAddDraft('');
            setComposer(null);
            flash(note.id);
            setAnnounce(t('hosted.savedFlash.saved'));
            later(() => setAnnounce(''), ANNOUNCE_MS);
            trackDocumentNoteAdded(doc.docType, body, noteAuthorKind(profile));
          },
          onError: (error) => {
            settled();
            fail(error);
          },
        },
      );
    } else {
      const noteId = composer.id;
      edit.mutate(
        { noteId, body },
        {
          onSuccess: (note) => {
            settled();
            setEditDrafts((d) => without(d, noteId));
            setComposer(null);
            flash(note.id);
            setAnnounce(t('hosted.savedFlash.saved'));
            later(() => setAnnounce(''), ANNOUNCE_MS);
            trackDocumentNoteEdited();
          },
          onError: (error) => {
            settled();
            fail(error);
          },
        },
      );
    }
  };

  const cancel = () => {
    if (editing === null) setAddDraft('');
    else setEditDrafts((d) => without(d, editing));
    attempt.succeeded();
    closeComposer();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeComposer(); // the draft stays
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      save();
    }
  };

  const openAdd = () => {
    setFailed(false);
    setComposer({ id: null });
  };

  const openEdit = (note: IssuedDocumentNote) => {
    setFailed(false);
    setEditDrafts((d) => ({ ...d, [note.id]: d[note.id] ?? note.body }));
    setComposer({ id: note.id });
  };

  const onDelete = (note: IssuedDocumentNote) => {
    setLeaving((l) => ({ ...l, [note.id]: note }));
    remove.mutate(
      { noteId: note.id },
      {
        onSuccess: () => {
          trackDocumentNoteDeleted();
          later(() => setLeaving((l) => without(l, note.id)), COLLAPSE_MS);
          toast(t('hosted.issue.notes.deleted'), {
            tone: 'info',
            motion: 'undo',
            drain: true,
            action: {
              label: t('hosted.issue.notes.undo'),
              onAction: () =>
                restore.mutate(
                  { noteId: note.id },
                  {
                    onSuccess: (back) => {
                      setLeaving((l) => without(l, note.id));
                      flash(back.id);
                    },
                    onError: () => toast(t('hosted.issue.notes.failed')),
                  },
                ),
            },
          });
        },
        onError: () => {
          setLeaving((l) => without(l, note.id));
          toast(t('hosted.issue.notes.failed'));
        },
      },
    );
  };

  const metaOf = (note: IssuedDocumentNote) => {
    const person = note.mine ? t('hosted.issue.history.you') : (note.author?.name ?? t('hosted.issue.history.former'));
    const when = `${dayLabelOf(note.createdAt, language, t)} ${clockOf(note.createdAt, language)}`;
    return [person, when, ...(note.editedAt ? [t('hosted.issue.notes.edited')] : [])].join(' · ');
  };

  const composerView = (
    <div className="hp-note-composer" data-testid="note-composer">
      <textarea
        ref={area}
        className="hp-note-field"
        aria-label={t('hosted.issue.notes.field')}
        aria-invalid={over || undefined}
        dir="auto"
        rows={3}
        value={draft}
        readOnly={saving}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        data-testid="note-field"
      />
      {remaining <= NOTE_COUNTER_FROM && (
        <p className={`hp-note-counter num${over ? ' hp-note-counter-over' : ''}`} data-testid="note-counter">
          {over ? t('hosted.issue.notes.over', { n: -remaining }) : t('hosted.issue.notes.left', { n: remaining })}
        </p>
      )}
      {failed && (
        <p className="hp-note-error" role="alert" data-testid="note-error">
          <ErrorIcon size={16} /> {t('hosted.issue.notes.failed')}
        </p>
      )}
      <div className="hp-note-actions">
        <Button type="button" variant="ghost" size="sm" onClick={cancel} data-testid="note-cancel">
          {t('common.cancel')}
        </Button>
        <Button type="button" size="sm" disabled={!canSave && !saving} isLoading={slow} keepLabelWhileLoading onClick={save} data-testid="note-save">
          {t('common.save')}
        </Button>
      </div>
    </div>
  );

  return (
    <section className="hp-notes" aria-labelledby="hp-notes-title" data-testid="document-notes">
      <h2 id="hp-notes-title" className="hp-notes-title">
        {t('hosted.issue.notes.title')}
      </h2>
      {notes.isPending && (
        <div className="hp-history-skeleton" aria-hidden="true">
          <span />
          <span />
        </div>
      )}
      {listed.length > 0 && (
        <ul className="hp-note-list">
          {listed.map((note) => (
            <li key={note.id} className="hp-note-wrap" data-leaving={leaving[note.id] ? true : undefined}>
              <div className={`hp-note-clip${flashId === note.id ? ' hp-row-flash' : ''}`}>
                {editing === note.id ? (
                  composerView
                ) : (
                  <div className="hp-note" data-testid="note">
                    <p className="hp-note-body" dir="auto">
                      {note.body}
                    </p>
                    <p className="hp-note-meta hp-muted">{metaOf(note)}</p>
                    {note.mine && (
                      <MoreActionsMenu
                        label={t('hosted.issue.notes.actions')}
                        buttonClassName="hp-note-menu"
                        actions={[
                          { label: t('hosted.issue.notes.edit'), onSelect: () => openEdit(note), disabled: !online },
                          { label: t('common.delete'), onSelect: () => onDelete(note), tone: 'danger', disabled: !online },
                        ]}
                      >
                        <OverflowIcon size={16} />
                      </MoreActionsMenu>
                    )}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {composer && editing === null ? (
        composerView
      ) : (
        <button ref={addButton} type="button" className="hp-note-add press" onClick={openAdd} data-testid="note-add">
          <AddIcon size={16} />
          {items.length === 0 && Object.keys(leaving).length === 0 ? t('hosted.issue.notes.addFirst') : t('hosted.issue.notes.add')}
        </button>
      )}
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>
    </section>
  );
}
