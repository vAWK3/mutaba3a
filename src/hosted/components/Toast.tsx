/* eslint-disable react-refresh/only-export-components */
import { Fragment, createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ErrorIcon, InfoIcon } from '../../components/icons/generated';

/**
 * One transient message at a time. Failures the person should act on are
 * announced with `role="alert"`, as before. MUT-133 adds a quiet `info` tone for
 * "Saved · …" after an income write, so a save whose row lands off screen is
 * never silent (design review 3A). Its live region is rendered empty from the
 * start and only filled: a live region inserted on demand is often not
 * announced (eng re-review A2). It carries `aria-live="polite"` rather than
 * `role="status"`, so an empty region is not a status landmark (the MUT-43
 * auth-state tests assert none is present while a session is checked). The second argument is an options object,
 * the shape MUT-91 builds on (it adds an action), so callers that pass only a
 * message keep the error tone.
 */

const TOAST_MS = 6000;

export type ToastTone = 'error' | 'info';
export interface ToastAction {
  label: string;
  onAction: () => void;
}
export interface ToastOptions {
  tone?: ToastTone;
  /** MUT-268: one button (Undo, Retry). Using it closes the toast; hovering or focusing the toast holds it open. */
  action?: ToastAction;
  /** MUT-648: a second, quieter choice beside the action (the other document after saving income). */
  secondaryAction?: ToastAction;
  /** MUT-338: overrides the tone's default icon (e.g. SaveFeedbackIcon instead of InfoIcon). None by default. */
  icon?: ReactNode;
  /** MUT-722: one quieter line under the message (what the action is for), read with it. */
  detail?: string;
  /**
   * MUT-734 (`docs/design/motion/2026-11-27/undo-toast`): the toast rises 14 px and fades in (420 ms spring, 240 ms
   * fade); its action fades it out in 150 ms before it goes. Info toasts only.
   */
  motion?: 'undo';
  /**
   * MUT-665 (`docs/design/motion/2026-11-29/statement-link`): a 60 × 3 drain bar that empties over the toast's 6 s,
   * from inline-end toward inline-start. It stops while the toast is hovered or focused, and the toast then runs out
   * only the time it had left, so the bar and the clock agree. Hidden from readers; hidden under reduced motion.
   */
  drain?: boolean;
  /** MUT-2767: the action takes the focus, when the control the keyboard was on went with what it did. */
  focusAction?: boolean;
  /** MUT-1248: how long it stays, in ms (default 6 s). The tips' "Fewer like this" Undo is 5 s. */
  ms?: number;
  /**
   * MUT-2206: runs once when the toast goes without its action being used: it ran out, or another toast replaced it.
   * A held write is sent here, so it goes exactly when its Undo is no longer on screen (hover holds both).
   */
  onClose?: () => void;
}
export type ShowToast = (message: string, options?: ToastOptions) => void;

const ToastContext = createContext<ShowToast>(() => {});

/** MUT-734 (undo-toast spec): the dismiss fade. */
const TOAST_LEAVE_MS = 150;

interface ToastState {
  message: string;
  tone: ToastTone;
  action?: ToastAction;
  secondaryAction?: ToastAction;
  icon?: ReactNode;
  detail?: string;
  motion?: 'undo';
  drain?: boolean;
  focusAction?: boolean;
  /** MUT-734: fading out after its action (150 ms), then gone. */
  leaving?: boolean;
  /** Bumped on every show, so an identical second message re-renders and is announced again. */
  id: number;
}

/** The CSS variable the after-save notice (`.hp-toast--notice`) reads to stack above whatever toast is showing (MUT-901). */
const TOAST_LIFT_VAR = '--hp-toast-lift';
const TOAST_LIFT_GAP_PX = 8;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const infoRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** When the running timer ends, and what a held drain toast has left (MUT-665). */
  const deadline = useRef(0);
  const left = useRef(TOAST_MS);
  const duration = useRef(TOAST_MS);

  /** MUT-2206: the showing toast's onClose, taken (so it runs once) when it goes without its action. */
  const onClose = useRef<(() => void) | undefined>(undefined);
  const closed = useCallback(() => {
    const run = onClose.current;
    onClose.current = undefined;
    run?.();
  }, []);

  const startTimer = useCallback(
    (ms: number = TOAST_MS) => {
      clearTimeout(timer.current);
      deadline.current = Date.now() + ms;
      timer.current = setTimeout(() => {
        closed();
        setToast(null);
      }, ms);
    },
    [closed],
  );

  const show = useCallback<ShowToast>(
    (message, options) => {
      closed();
      onClose.current = options?.onClose;
      setToast((current) => ({
        message,
        tone: options?.tone ?? 'error',
        action: options?.action,
        secondaryAction: options?.secondaryAction,
        icon: options?.icon,
        detail: options?.detail,
        motion: options?.motion,
        drain: options?.drain,
        focusAction: options?.focusAction,
        id: (current?.id ?? 0) + 1,
      }));
      duration.current = options?.ms ?? TOAST_MS;
      startTimer(duration.current);
    },
    [startTimer, closed],
  );

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      closed();
    },
    [closed],
  );

  // MUT-901: the after-save notice shares this corner; it stacks above a toast that is up, never under it.
  useLayoutEffect(() => {
    const height = toast ? (toast.tone === 'error' ? errorRef.current : infoRef.current)?.offsetHeight ?? 0 : 0;
    const root = document.documentElement.style;
    if (height > 0) root.setProperty(TOAST_LIFT_VAR, `${height + TOAST_LIFT_GAP_PX}px`);
    else root.removeProperty(TOAST_LIFT_VAR);
  }, [toast]);
  useEffect(
    () => () => {
      document.documentElement.style.removeProperty(TOAST_LIFT_VAR);
    },
    [],
  );

  const focusId = toast?.focusAction ? toast.id : null;
  useEffect(() => {
    if (focusId !== null) infoRef.current?.querySelector<HTMLButtonElement>('.hp-toast-action')?.focus();
  }, [focusId]);

  const info = toast?.tone === 'info' ? toast : null;
  // While the pointer or focus is on a toast with an action, it stays (craft spec 2: until the next action). A drain
  // toast then resumes with the time it had left, as its bar does (MUT-665); the others start their 6 s again.
  const pause = () => {
    clearTimeout(timer.current);
    left.current = Math.max(0, deadline.current - Date.now());
  };
  const resume = () => startTimer(toast?.drain ? left.current : duration.current);
  const hold = { onPointerEnter: pause, onPointerLeave: resume, onFocus: pause, onBlur: resume };
  const button = (action: ToastAction, quiet: boolean) => (
    <button
      type="button"
      className={quiet ? 'hp-link-button press hp-toast-action hp-toast-action--quiet' : 'hp-link-button press hp-toast-action'}
      onClick={() => {
        // Its action is the answer: the toast goes without its onClose (MUT-2206).
        onClose.current = undefined;
        if (toast?.motion) {
          // MUT-734: the undo toast's 150 ms fade before it goes (reduced motion: the same fade, nothing moves).
          clearTimeout(timer.current);
          setToast((current) => (current ? { ...current, leaving: true } : current));
          timer.current = setTimeout(() => setToast(null), TOAST_LEAVE_MS);
        } else setToast(null);
        action.onAction();
      }}
    >
      {action.label}
    </button>
  );
  const actionButton = (current: ToastState) =>
    current.action && (
      <>
        {button(current.action, false)}
        {current.secondaryAction && button(current.secondaryAction, true)}
      </>
    );

  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast?.tone === 'error' && (
        <div ref={errorRef} className="hp-toast" role="alert" {...hold}>
          <ErrorIcon className="hp-banner-icon" />
          <span>{toast.message}</span>
          {actionButton(toast)}
        </div>
      )}
      <div ref={infoRef} className={info ? ['hp-toast hp-toast-info', info.motion ? 'hp-toast--rise' : null, info.leaving ? 'hp-toast--leaving' : null].filter(Boolean).join(' ') : 'sr-only'} aria-live="polite" aria-atomic="true" data-testid="toast-live" {...hold}>
        {info && (
          <>
            {/* Keyed by show, so a second save inside the window replays its icon (MUT-338) */}
            <Fragment key={`icon-${info.id}`}>{info.icon ?? <InfoIcon className="hp-banner-icon" />}</Fragment>
            {info.detail ? (
              <span key={`text-${info.id}`} className="hp-toast-text">
                <span>{info.message}</span>
                <span className="hp-toast-detail">{info.detail}</span>
              </span>
            ) : (
              <span key={`text-${info.id}`}>{info.message}</span>
            )}
            {actionButton(info)}
            {info.drain && (
              <span className="hp-toast-drain" aria-hidden="true">
                <i key={info.id} />
              </span>
            )}
          </>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ShowToast {
  return useContext(ToastContext);
}
