import { useEffect } from "react";
import { EmailInIcon } from "../../components/icons/generated";
import { useLanguage } from "../../lib/i18n/core";
import { localDayOf, stripViewOf, type StripView } from "../data/receiptEmail";
import {
  isReceiptEmailOff,
  useDismissEmailIntro,
  useReceiptEmail,
  useReceiptEmailArrivals,
} from "../data/receiptEmailQueries";
import { formatDay } from "../format/dates";
import { trackPortal } from "../analytics/portalAnalytics";
import { markEmailDoor } from "../data/receiptEmailDoor";
import { Scene } from "./Scene";
import { useAccountDrawers } from "../shell/AccountDrawers";

/**
 * The Receipts screen's door to receipts by email (MUT-1075, layout B): a card until the first email arrives, then one
 * line, "Last received {date} · {used} of {cap} this month"; butter near the cap, at the cap and while mail is held,
 * lavender when Gmail asks to confirm forwarding. One button opens the drawer. Starter, a failed read and a person the
 * feature is off for see nothing here (the You › Account row says "On paid plans").
 */
export function ReceiptEmailStrip() {
  const { t, language } = useLanguage();
  const drawers = useAccountDrawers();
  const state = useReceiptEmail();
  const arrivals = useReceiptEmailArrivals(Boolean(state.data?.available));
  const dismiss = useDismissEmailIntro();
  const cardShown =
    Boolean(state.data?.available) &&
    state.data !== undefined &&
    state.data.lastReceivedAt === null &&
    !state.data.introSeen;
  useEffect(() => {
    if (cardShown) void trackPortal("receipt_email_onboarding_seen", {});
  }, [cardShown]);
  if (!state.data || (state.isError && isReceiptEmailOff(state.error)))
    return null;
  const view = stripViewOf(state.data, arrivals.data?.arrivals ?? []);
  if (!view) return null;
  const releasesOn = state.data.month.resetsOn;
  const count = t("hosted.emailIn.count", { used: view.used, cap: view.cap });
  const date = state.data.lastReceivedAt
    ? formatDay(localDayOf(state.data.lastReceivedAt), language)
    : "";
  const line = lineOf(view, {
    t,
    count,
    date,
    releasesOn: formatDay(releasesOn, language),
    held: view.held,
  });
  const open = () => {
    markEmailDoor("strip");
    drawers.openEmailReceipts();
  };
  if (view.kind === "card") {
    return (
      <section
        className="hp-email-strip hp-email-strip-card"
        data-strip="card"
        aria-label={t("hosted.emailIn.title")}
      >
        <button
          type="button"
          className="hp-email-strip-button"
          aria-label={t("hosted.emailIn.open", {
            line: t("hosted.emailIn.featureLine"),
          })}
          onClick={open}
        >
          <Scene name="email-in" size={96} />
          <span className="hp-email-strip-card-text">
            <strong>{t("hosted.emailIn.title")}</strong>
            <span>{t("hosted.emailIn.featureLine")}</span>
            <small>{t("hosted.emailIn.landsIn")}</small>
          </span>
        </button>
        <button
          type="button"
          className="hp-email-strip-close"
          aria-label={t("hosted.emailIn.cardClose")}
          onClick={() => {
            void trackPortal("receipt_email_onboarding_dismissed", {});
            dismiss.mutate();
          }}
        >
          ×
        </button>
      </section>
    );
  }
  return (
    <section
      className={`hp-email-strip hp-email-strip-line hp-email-strip-${view.kind}`}
      data-strip={view.kind}
      aria-label={t("hosted.emailIn.title")}
    >
      <button
        type="button"
        className="hp-email-strip-button"
        aria-label={t("hosted.emailIn.open", { line })}
        onClick={open}
      >
        <EmailInIcon size={20} className="hp-email-strip-icon" />
        <span>{line}</span>
      </button>
    </section>
  );
}

function lineOf(
  view: StripView,
  f: {
    t: ReturnType<typeof useLanguage>["t"];
    count: string;
    date: string;
    releasesOn: string;
    held: number;
  },
): string {
  switch (view.kind) {
    case "off":
      return f.t("hosted.emailIn.off");
    case "gmail":
      return f.t("hosted.emailIn.gmailConfirm");
    case "held":
      return f.t("hosted.emailIn.heldCount", { n: f.held, date: f.releasesOn });
    case "cap":
      return f.t("hosted.emailIn.atCapUntil", { date: f.releasesOn });
    default:
      return f.date
        ? f.t("hosted.emailIn.lastReceivedCount", {
            date: f.date,
            count: f.count,
          })
        : f.count;
  }
}
