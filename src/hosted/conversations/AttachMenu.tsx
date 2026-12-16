import { useEffect, useRef, useState } from 'react';
import { AddIcon, FileIcon, ReceiptIcon } from '../../components/icons/generated';
import { useT } from '../../lib/i18n/core';
import type { AttachSource } from './conversationFiles';

/**
 * MUT-1999 (layout B): the composer's plus. It opens a small menu of where a file comes from: this computer, or a
 * document already in MTB3A. `SOURCES` is the seam: the Docs add-on's documents join as one more row (not built, not shown).
 */
export interface AttachMenuProps {
  onFiles: (files: File[]) => void;
  onDocuments: () => void;
  disabled?: boolean;
}

const ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';

export function AttachMenu({ onFiles, onDocuments, disabled = false }: AttachMenuProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };
    const onPointer = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  const choose = (id: AttachSource) => {
    setOpen(false);
    if (id === 'upload') input.current?.click();
    else onDocuments();
  };
  const rows: { id: AttachSource; label: string; icon: typeof FileIcon }[] = [
    { id: 'upload', label: t('hosted.conv.files.fromComputer'), icon: FileIcon },
    { id: 'document', label: t('hosted.conv.files.fromDocuments'), icon: ReceiptIcon },
  ];

  return (
    <div className="hp-attach" ref={root}>
      <button type="button" className="hp-attach-button press" aria-label={t('hosted.conv.files.add')} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen((value) => !value)} data-testid="attach-button">
        <AddIcon size={20} />
      </button>
      {open && (
        <div className="hp-attach-menu" role="menu" data-testid="attach-menu">
          {rows.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="menuitem"
              className="hp-attach-row press"
              data-testid={`attach-${id}`}
              onClick={() => choose(id)}
            >
              <Icon size={18} />
              <span>{label}</span>
            </button>
          ))}
        </div>
      )}
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept={ACCEPT}
        data-testid="attach-input"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          if (files.length > 0) onFiles(files);
        }}
      />
    </div>
  );
}
