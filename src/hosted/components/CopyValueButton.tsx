import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { useT } from '../../lib/i18n/core';

/**
 * MUT-1412: a Copy button beside a value. One tap copies; the button's own label turns to "Copied" for a moment (no toast).
 * `read` may be asynchronous (the full ID number is an audited read); it is asked on the tap, never before.
 */
export interface CopyValueButtonProps {
  /** What the control is for ("Copy company number"): the accessible name. */
  label: string;
  read: () => Promise<string | null> | string | null;
  disabled?: boolean;
  onCopied?: () => void;
}

const COPIED_MS = 1500;

export function CopyValueButton({ label, read, disabled, onCopied }: CopyValueButtonProps) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    const value = await read();
    if (value === null || value === '') return;
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return;
    }
    onCopied?.();
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), COPIED_MS);
  };

  return (
    <Button type="button" variant="ghost" size="sm" className="hp-copy" onClick={() => void copy()} disabled={disabled} aria-label={label} aria-live="polite">
      {copied ? t('hosted.desk.identity.copied') : t('hosted.desk.identity.copy')}
    </Button>
  );
}
