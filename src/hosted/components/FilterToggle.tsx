/** MUT-2539: an on/off filter of a list's filter row: pressed while it is on, so one set by a link shows and one press clears it. */
export function FilterToggle({ label, on, onChange, testId }: { label: string; on: boolean; onChange: (on: boolean) => void; testId: string }) {
  return (
    <button type="button" className="hp-doc-chip press" aria-pressed={on} onClick={() => onChange(!on)} data-testid={testId}>
      {label}
    </button>
  );
}
