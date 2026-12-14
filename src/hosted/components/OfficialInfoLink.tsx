import { InfoIcon } from '../../components/icons/generated';

/**
 * MUT-1948: an (i) that opens an official page in a new tab. A plain link, never a button: it leaves the drawer, so the
 * drawer and what was typed stay as they are. The accessible name is the caller's (the choice it sits beside).
 */
export function OfficialInfoLink({ href, label }: { href: string; label: string }) {
  return (
    <a className="hp-info-link" href={href} target="_blank" rel="noopener noreferrer" aria-label={label} title={label}>
      <InfoIcon size={16} />
    </a>
  );
}
