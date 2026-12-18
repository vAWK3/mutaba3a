import { Fragment, type KeyboardEvent, type ReactNode } from 'react';
import { usePopover } from '../shell/usePopover';

/**
 * A "⋯" button and the menu it opens (MUT-503 D4, DR5/DR7; first written inline for a group's actions, 21A). The
 * menu grows from the button's end (`hp-grow-from-end`); ↑/↓, Home and End move between items; Escape or an outside
 * press closes it and returns focus to the button (usePopover). Choosing an item closes it first, then acts.
 */
export interface MoreAction {
  label: string;
  onSelect: () => void;
  /** MUT-1590: a destructive item (rose text); it goes last. */
  tone?: 'danger';
  /** MUT-1590: shown but not selectable (needs the server while offline). */
  disabled?: boolean;
  /** MUT-1796: a small icon of the product's own set before the label (the VAT line's Add receipts menu). */
  icon?: ReactNode;
  /** MUT-2142: a second, quieter line under the label (a next step's `{type} · {amount}`). */
  detail?: string;
  /** MUT-2142: a divider follows this item (the end of the next steps group). */
  dividerAfter?: boolean;
  /** MUT-2073: the chosen entry of a filter menu (Income's State); marked for the eye and for `aria-current`. */
  current?: boolean;
}

export interface MoreActionsMenuProps {
  /** The button's and the menu's accessible name ("More actions"). */
  label: string;
  actions: readonly MoreAction[];
  /** The button's look; the group page's is a small secondary button, a receipt card's a glass chip. */
  buttonClassName: string;
  /** Extra placement for the panel (`hp-group-menu`, `hp-receipt-menu`). */
  panelClassName?: string;
  /** What the button shows; "⋯" by default. */
  children?: ReactNode;
  /** MUT-1590: open upward from the button (a bar at the bottom of the page), anchored to its end. */
  placement?: 'up';
}

export function MoreActionsMenu({ label, actions, buttonClassName, panelClassName, children = '⋯', placement }: MoreActionsMenuProps) {
  const { open, close, toggle, buttonRef, panelRef } = usePopover();

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(panelRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: (at + 1) % items.length, ArrowUp: (at - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[event.key];
    if (to === undefined || items.length === 0) return;
    event.preventDefault();
    items[to]?.focus();
  };

  return (
    <>
      <button ref={buttonRef} type="button" className={`${buttonClassName} press`} aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={toggle}>
        {children}
      </button>
      {open && (
        <div ref={panelRef} className={`hp-popover hp-grow-from-end ${placement === 'up' ? 'hp-menu-up' : ''} ${panelClassName ?? ''}`} role="menu" aria-label={label} onKeyDown={onKeyDown}>
          {actions.map((action, index) => (
            <Fragment key={`${action.label}-${index}`}>
            <button
              type="button"
              role="menuitem"
              className={`hp-menu-item press${action.tone === 'danger' ? ' hp-menu-item-danger' : ''}${action.current ? ' hp-menu-item-current' : ''}`}
              aria-current={action.current ? 'true' : undefined}
              disabled={action.disabled}
              onClick={() => {
                close(false);
                action.onSelect();
              }}
            >
              {action.icon}
              {action.detail ? (
                <span className="hp-menu-item-text">
                  {action.label}
                  <small className="hp-menu-item-detail">{action.detail}</small>
                </span>
              ) : (
                action.label
              )}
            </button>
            {action.dividerAfter && <hr className="hp-menu-divider" />}
            </Fragment>
          ))}
        </div>
      )}
    </>
  );
}
