import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { EmailInIcon } from "../../components/icons/generated";
import { Button } from "../../components/ui/Button";
import { RowSwitch } from "./YouRows";
import { useLanguage } from "../../lib/i18n/core";
import {
  ApiError,
  api,
  type HostedProfile,
  type ReceiptEmail,
  type ReceiptEmailArrival,
  type ReceiptEmailSender,
} from "../api/client";
import { trackPortal } from "../analytics/portalAnalytics";
import { takeEmailDoor } from "../data/receiptEmailDoor";
import { useAttemptKey } from "../data/attemptKey";
import {
  atSenderLimit,
  canRemove,
  canResend,
  localDayOf,
  orderedSenders,
} from "../data/receiptEmail";
import {
  isReceiptEmailOff,
  useInvalidateReceiptEmail,
  useReceiptEmail,
  useReceiptEmailArrivals,
  useSetReceiptEmailEnabled,
} from "../data/receiptEmailQueries";
import { formatDay } from "../format/dates";
import { useMe, useOptionalProfile } from "../session/me";
import { useAccountDrawers } from "../shell/AccountDrawers";
import { CopyField } from "./CopyField";
import { Drawer } from "./Drawer";
import { Skeleton, Unreachable } from "./QueryView";
import { useToast } from "./Toast";

/**
 * Receipts by email (MUT-1075, epic MUT-1067, layout B "Where receipts land"): one drawer with three sections, Address,
 * Your addresses (with the add form) and Recent emails. Opened from the Receipts strip, You › Account (`?emailReceipts=true`)
 * and, for an accountant, a client's book, where `profileId` fixes the profile and only the accountant's own
 * addresses show. Starter sees the one line and See plans. A removal waits out its Undo toast before it is sent.
 */
const UNDO_MS = 6000;

export interface ReceiptEmailDrawerProps {
  onClose: () => void;
  /** An accountant's client: the profile is fixed and nothing is picked. */
  profileId?: string;
  /** That client's profile name, for the heading. */
  profileName?: string;
}

export function ReceiptEmailDrawer({
  onClose,
  profileId,
  profileName,
}: ReceiptEmailDrawerProps) {
  const { t } = useLanguage();
  const state = useReceiptEmail(profileId);
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !state.data?.available) return;
    opened.current = true;
    void trackPortal("receipt_email_sheet_opened", { from: takeEmailDoor() });
  }, [state.data?.available]);
  const title = profileName
    ? t("hosted.emailIn.sendersFor", { profile: profileName })
    : t("hosted.emailIn.title");
  // 404 means receipts by email is off for this person: close rather than show an empty drawer.
  const off = state.isError && isReceiptEmailOff(state.error);
  useEffect(() => {
    if (off) onClose();
  }, [off, onClose]);
  return (
    <Drawer
      title={title}
      icon={<EmailInIcon size={22} />}
      onClose={onClose}
      closeLabel={t("common.close")}
    >
      {state.isPending ? (
        <Skeleton rows={3} />
      ) : state.isError ? (
        <Unreachable onRetry={() => void state.refetch()} />
      ) : state.data.available ? (
        <Body data={state.data} profileId={profileId} />
      ) : (
        <Starter onClose={onClose} />
      )}
    </Drawer>
  );
}

function Starter({ onClose }: { onClose: () => void }) {
  const { t } = useLanguage();
  const drawers = useAccountDrawers();
  return (
    <section className="hp-email-in-section">
      <p>{t("hosted.emailIn.paidOnly")}</p>
      <Button
        variant="primary"
        onClick={() => {
          onClose();
          // Close first, then open Billing: both live in the URL, so the second replaces the first's key.
          window.setTimeout(() => drawers.openBilling("subscribe"), 0);
        }}
      >
        {t("hosted.billing.starter.seePlans")}
      </Button>
    </section>
  );
}

function Body({
  data,
  profileId,
}: {
  data: ReceiptEmail;
  profileId: string | undefined;
}) {
  const { t } = useLanguage();
  const arrivals = useReceiptEmailArrivals(profileId === undefined);
  return (
    <>
      {data.gmailConfirmations.map((g) => (
        <section
          key={g.code}
          className="hp-email-in-gmail"
          aria-label={t("hosted.emailIn.gmailAsk", { email: g.email })}
        >
          <p>{t("hosted.emailIn.gmailAsk", { email: g.email })}</p>
          <a
            className="btn btn-primary btn-md"
            href={g.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t("hosted.emailIn.gmailConfirm")}{" "}
            <span className="sr-only">{t("common.opensInNewTab")}</span>
          </a>
        </section>
      ))}
      {profileId === undefined && <Switcher enabled={data.enabled} />}
      <section className="hp-email-in-section">
        <CopyField
          label={t("hosted.emailIn.addressLabel")}
          value={data.address}
          onCopied={() => void trackPortal("receipt_email_address_copied", {})}
        />
      </section>
      <Senders data={data} profileId={profileId} />
      {profileId === undefined && (
        <Recent
          arrivals={arrivals.data?.arrivals ?? []}
          failed={arrivals.isError && !isReceiptEmailOff(arrivals.error)}
        />
      )}
    </>
  );
}

/** MUT-1141: receipts by email on or off for the account. Off refuses mail from your addresses; nothing is deleted. */
function Switcher({ enabled }: { enabled: boolean }) {
  const { t } = useLanguage();
  const set = useSetReceiptEmailEnabled();
  return (
    <section className="hp-email-in-section hp-email-in-switch">
      <RowSwitch
        label={t("hosted.emailIn.switch")}
        on={enabled}
        busy={set.isPending}
        onToggle={() => set.mutate(!enabled)}
      />
      {set.isError && (
        <p role="alert" className="hp-email-in-note hp-email-in-problem">
          {t("hosted.emailIn.sendFailed")}
        </p>
      )}
    </section>
  );
}

// ---- Your addresses -------------------------------------------------------------------------------------------------

function Senders({
  data,
  profileId,
}: {
  data: ReceiptEmail;
  profileId: string | undefined;
}) {
  const { t } = useLanguage();
  const me = useMe();
  const showToast = useToast();
  const refresh = useInvalidateReceiptEmail();
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const pending = useRef(new Map<string, ReceiptEmailSender>());
  const profiles = me.profiles;
  // The profiles an address can point at: the ones the person owns (the server refuses the rest).
  const choices = profiles.some((p) => p.owned)
    ? profiles.filter((p) => p.owned)
    : profiles;
  const nameOf = (id: string) => profiles.find((p) => p.id === id)?.name ?? "";

  const send = (sender: ReceiptEmailSender) => {
    timers.current.delete(sender.id);
    pending.current.delete(sender.id);
    void api
      .removeReceiptEmailSender(sender.id)
      .catch(() => undefined)
      .finally(() => {
        setHidden((h) => new Set([...h].filter((id) => id !== sender.id)));
        void refresh();
      });
  };
  // A removal still waiting for its Undo goes out when the drawer closes.
  useEffect(() => {
    const waiting = timers.current;
    const rows = pending.current;
    return () => {
      for (const [id, timer] of waiting) {
        clearTimeout(timer);
        const row = rows.get(id);
        if (row)
          void api.removeReceiptEmailSender(row.id).catch(() => undefined);
      }
      waiting.clear();
    };
  }, []);

  function remove(sender: ReceiptEmailSender) {
    setHidden((h) => new Set(h).add(sender.id));
    pending.current.set(sender.id, sender);
    timers.current.set(
      sender.id,
      setTimeout(() => send(sender), UNDO_MS),
    );
    showToast(t("hosted.emailIn.removed", { email: sender.email }), {
      tone: "info",
      motion: "undo",
      action: {
        label: t("hosted.emailIn.undo"),
        onAction: () => {
          clearTimeout(timers.current.get(sender.id));
          timers.current.delete(sender.id);
          pending.current.delete(sender.id);
          setHidden((h) => new Set([...h].filter((id) => id !== sender.id)));
        },
      },
    });
  }

  const visible = orderedSenders(data.senders).filter((s) => !hidden.has(s.id));
  const fixed = profileId !== undefined;
  return (
    <section className="hp-email-in-section" aria-labelledby="email-in-senders">
      <h3 id="email-in-senders" className="hp-email-in-heading">
        {t("hosted.emailIn.senders")}
      </h3>
      <ul className="hp-email-in-list">
        {visible.map((sender) => (
          <SenderRow
            key={sender.id}
            sender={sender}
            profileName={nameOf(sender.profileId)}
            fixedProfile={fixed}
            choices={choices}
            onRemove={() => remove(sender)}
            onChanged={() => void refresh()}
          />
        ))}
      </ul>
      <AddForm data={data} profileId={profileId} choices={choices} />
    </section>
  );
}

function statusText(
  t: ReturnType<typeof useLanguage>["t"],
  sender: ReceiptEmailSender,
  profileName: string,
): string {
  switch (sender.status) {
    case "verified":
      return t("hosted.emailIn.verified");
    case "pending":
      return t("hosted.emailIn.pending");
    case "expired":
      return t("hosted.emailIn.expired");
    case "paused":
      return sender.pausedReason === "read_only"
        ? t("hosted.emailIn.pausedReadOnly", { profile: profileName })
        : t("hosted.emailIn.pausedNoAccess", { profile: profileName });
  }
}

function SenderRow({
  sender,
  profileName,
  fixedProfile,
  choices,
  onRemove,
  onChanged,
}: {
  sender: ReceiptEmailSender;
  profileName: string;
  fixedProfile: boolean;
  choices: readonly HostedProfile[];
  onRemove: () => void;
  onChanged: () => void;
}) {
  const { t } = useLanguage();
  const [note, setNote] = useState<string | null>(null);
  const resend = useMutation({
    mutationFn: () => api.resendReceiptEmailSender(sender.id),
    onSuccess: () => {
      setNote(null);
      onChanged();
    },
    onError: (err) =>
      setNote(
        err instanceof ApiError && err.status === 429
          ? t("hosted.emailIn.resendLimited")
          : t("hosted.emailIn.sendFailed"),
      ),
  });
  const move = useMutation({
    mutationFn: (profileId: string) =>
      api.moveReceiptEmailSender(sender.id, profileId),
    onSuccess: onChanged,
    onError: () => setNote(t("hosted.emailIn.sendFailed")),
  });
  const tone =
    sender.status === "verified"
      ? "ok"
      : sender.status === "paused"
        ? "warn"
        : "wait";
  return (
    <li className="hp-email-in-row" data-sender-status={sender.status}>
      <div className="hp-email-in-row-main">
        <bdi dir="ltr" className="hp-email-in-address">
          {sender.email}
        </bdi>
        <span className={`hp-email-in-chip hp-email-in-chip-${tone}`}>
          {statusText(t, sender, profileName)}
        </span>
        {sender.isAccountEmail && (
          <span className="hp-email-in-sub">
            {t("hosted.emailIn.accountEmail")}
          </span>
        )}
        {!sender.mine && sender.addedBy && (
          <span className="hp-email-in-sub">
            {t("hosted.emailIn.addedBy", { name: sender.addedBy.name })}
          </span>
        )}
      </div>
      <div className="hp-email-in-row-actions">
        {sender.mine && !fixedProfile && choices.length > 1 && (
          <label className="hp-email-in-profile">
            <span className="sr-only">{t("hosted.emailIn.profile")}</span>
            <select
              className="input"
              value={sender.profileId}
              disabled={move.isPending}
              onChange={(e) => move.mutate(e.target.value)}
            >
              {choices.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {canResend(sender) && sender.mine && (
          <Button
            variant="secondary"
            size="sm"
            isLoading={resend.isPending}
            onClick={() => resend.mutate()}
          >
            {t("hosted.emailIn.resend")}
          </Button>
        )}
        {canRemove(sender) && (
          <Button variant="ghost" size="sm" onClick={onRemove}>
            {t("hosted.emailIn.remove")}
          </Button>
        )}
      </div>
      {sender.status === "pending" && (
        <p className="hp-email-in-note">{t("hosted.emailIn.pendingHint")}</p>
      )}
      {note && (
        <p role="status" className="hp-email-in-note">
          {note}
        </p>
      )}
    </li>
  );
}

// ---- Add an address -------------------------------------------------------------------------------------------------

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function AddForm({
  data,
  profileId,
  choices,
}: {
  data: ReceiptEmail;
  profileId: string | undefined;
  choices: readonly HostedProfile[];
}) {
  const { t } = useLanguage();
  const current = useOptionalProfile();
  const refresh = useInvalidateReceiptEmail();
  const attempt = useAttemptKey();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [target, setTarget] = useState(
    profileId ?? current?.id ?? choices[0]?.id ?? "",
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const full = atSenderLimit(data.senders, data.maxSenders);

  const add = useMutation({
    mutationFn: (body: { email: string; profileId: string }) =>
      api.addReceiptEmailSender(body, attempt.keyFor(body)),
    onSuccess: (row, body) => {
      attempt.succeeded();
      void trackPortal("receipt_email_sender_added", {
        verified: row.status === "verified",
      });
      setSentTo(body.email);
      setEmail("");
      setProblem(null);
      setOpen(false);
      void refresh();
    },
    onError: (err) => {
      attempt.succeeded();
      if (err instanceof ApiError && err.code === "SENDER_TAKEN")
        setProblem(t("hosted.emailIn.taken"));
      else if (err instanceof ApiError && err.code === "SENDER_ADDRESS_REFUSED")
        setProblem(t("hosted.emailIn.refused"));
      else if (err instanceof ApiError && err.code === "SENDER_LIMIT")
        setProblem(t("hosted.emailIn.maxSenders", { max: data.maxSenders }));
      else if (err instanceof ApiError && err.status === 429)
        setProblem(t("hosted.emailIn.resendLimited"));
      else if (err instanceof ApiError && err.status === 422)
        setProblem(t("hosted.emailIn.invalid"));
      else setProblem(t("hosted.emailIn.sendFailed"));
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = email.trim();
    if (!EMAIL_SHAPE.test(value))
      return setProblem(t("hosted.emailIn.invalid"));
    if (
      data.senders.some(
        (s) =>
          s.email.toLowerCase() === value.toLowerCase() &&
          (profileId === undefined || s.profileId === profileId),
      )
    )
      return setProblem(t("hosted.emailIn.alreadyListed"));
    setProblem(null);
    setSentTo(null);
    add.mutate({ email: value, profileId: target });
  }

  if (full) {
    return (
      <p className="hp-email-in-note">
        {t("hosted.emailIn.maxSenders", { max: data.maxSenders })}
      </p>
    );
  }
  return (
    <>
      {sentTo && (
        <p role="status" className="hp-email-in-note">
          {t("hosted.emailIn.linkSent", { email: sentTo })}
        </p>
      )}
      {!open ? (
        <Button variant="secondary" onClick={() => setOpen(true)}>
          {t("hosted.emailIn.add")}
        </Button>
      ) : (
        <form className="hp-email-in-add" onSubmit={submit} noValidate>
          <label className="form-group">
            <span className="form-label">{t("hosted.emailIn.emailField")}</span>
            <input
              className="input"
              type="email"
              dir="ltr"
              autoComplete="off"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={problem ? true : undefined}
            />
          </label>
          {profileId === undefined && choices.length > 1 && (
            <label className="form-group">
              <span className="form-label">{t("hosted.emailIn.profile")}</span>
              <select
                className="input"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              >
                {choices.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {problem && (
            <p role="alert" className="hp-email-in-note hp-email-in-problem">
              {problem}
            </p>
          )}
          <div className="hp-email-in-add-actions">
            <Button type="submit" variant="primary" isLoading={add.isPending}>
              {t(
                add.isPending
                  ? "hosted.emailIn.sending"
                  : "hosted.emailIn.sendLink",
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setOpen(false);
                setProblem(null);
              }}
            >
              {t("hosted.emailIn.cancel")}
            </Button>
          </div>
        </form>
      )}
    </>
  );
}

// ---- Recent emails --------------------------------------------------------------------------------------------------

function Recent({
  arrivals,
  failed,
}: {
  arrivals: readonly ReceiptEmailArrival[];
  failed: boolean;
}) {
  const { t, language } = useLanguage();
  return (
    <section className="hp-email-in-section" aria-labelledby="email-in-recent">
      <h3 id="email-in-recent" className="hp-email-in-heading">
        {t("hosted.emailIn.recent")}
      </h3>
      {failed ? (
        <p className="hp-email-in-note">{t("hosted.emailIn.loadFailed")}</p>
      ) : arrivals.length === 0 ? (
        <p className="hp-email-in-note">{t("hosted.emailIn.recentEmpty")}</p>
      ) : (
        <ul className="hp-email-in-list">
          {arrivals.map((a) => (
            <li key={a.id} className="hp-email-in-row" data-outcome={a.outcome}>
              <div className="hp-email-in-row-main">
                {a.subject && (
                  <bdi className="hp-email-in-subject">{a.subject}</bdi>
                )}
                <span className="hp-email-in-sub">
                  {formatDay(localDayOf(a.receivedAt), language)}
                </span>
                {a.mode === "auto" && (
                  <span className="hp-email-in-chip hp-email-in-chip-wait">
                    {t("hosted.emailIn.autoTag")}
                  </span>
                )}
              </div>
              <span
                className={`hp-email-in-outcome hp-email-in-outcome-${a.outcome}`}
              >
                {a.outcome === "held" && a.releasesOn
                  ? t("hosted.emailIn.outcome.held", {
                      date: formatDay(a.releasesOn, language),
                    })
                  : t(`hosted.emailIn.outcome.${a.outcome}`)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
