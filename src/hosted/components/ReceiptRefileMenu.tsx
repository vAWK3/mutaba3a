import { useState } from "react";
import { useLanguage } from "../../lib/i18n/core";
import { ApiError, type Expense } from "../api/client";
import { closedMonthOf } from "../data/closeRules";
import { useExpenses } from "../data/expenseQueries";
import { useRefileReceipt } from "../data/receiptQueries";
import { formatDecimal } from "../format/DecimalAmount";
import { formatDay } from "../format/dates";
import { usePopover } from "../shell/usePopover";
import { Button } from "../../components/ui/Button";
import { useToast } from "./Toast";

/**
 * MUT-1328 (ADR-461): Move on a receipt in the expense drawer. A menu beside Delete: Back to To review, a filter, and
 * the profile's other expenses (newest first, the list's first page); picking one moves the receipt there. The caller
 * shows it only where the receipts library is on and the expense may change.
 */
export interface ReceiptRefileMenuProps {
  profileId: string;
  expenseId: string;
  receiptId: string;
  filename: string;
}

export function ReceiptRefileMenu({
  profileId,
  expenseId,
  receiptId,
  filename,
}: ReceiptRefileMenuProps) {
  const { t } = useLanguage();
  const showToast = useToast();
  const refile = useRefileReceipt(profileId, expenseId);
  const { open, close, toggle, buttonRef, panelRef } = usePopover();

  const move = async (to: string | null) => {
    close(false);
    try {
      await refile.mutateAsync({ receiptId, to });
      showToast(t("hosted.expenses.drawer.receipts.refile.moved"), {
        tone: "info",
      });
    } catch (error) {
      showToast(refileErrorText(error, t));
    }
  };

  return (
    <span className="hp-refile">
      <Button
        ref={buttonRef}
        type="button"
        variant="ghost"
        size="sm"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t("hosted.expenses.drawer.receipts.refile.menu")}: ${filename}`}
        disabled={refile.isPending}
        onClick={toggle}
      >
        {t("hosted.expenses.drawer.receipts.move")}
      </Button>
      {open && (
        <div
          ref={panelRef}
          className="hp-popover hp-grow-from-start hp-refile-menu"
          role="menu"
          aria-label={t("hosted.expenses.drawer.receipts.refile.menu")}
        >
          <button
            type="button"
            role="menuitem"
            className="hp-menu-item press"
            onClick={() => void move(null)}
          >
            {t("hosted.expenses.drawer.receipts.refile.toReview")}
          </button>
          <ExpenseChoices
            profileId={profileId}
            exceptId={expenseId}
            onPick={(id) => void move(id)}
          />
        </div>
      )}
    </span>
  );
}

/** The other expenses, mounted only while the menu is open so a closed menu loads nothing. */
function ExpenseChoices({
  profileId,
  exceptId,
  onPick,
}: {
  profileId: string;
  exceptId: string;
  onPick: (expenseId: string) => void;
}) {
  const { t, language } = useLanguage();
  const [query, setQuery] = useState("");
  const expenses = useExpenses(profileId, {});
  const needle = query.trim().toLocaleLowerCase();
  const others = (expenses.data ?? []).filter(
    (e) =>
      e.id !== exceptId &&
      (!needle || labelOf(e).toLocaleLowerCase().includes(needle)),
  );

  return (
    <>
      <input
        type="search"
        className="form-input hp-refile-search"
        dir="auto"
        placeholder={t("hosted.expenses.drawer.receipts.refile.search")}
        aria-label={t("hosted.expenses.drawer.receipts.refile.search")}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="hp-refile-list">
        {expenses.isLoading && (
          <p className="hp-menu-note hp-muted">{t("common.loading")}</p>
        )}
        {!expenses.isLoading && others.length === 0 && (
          <p className="hp-menu-note hp-muted">
            {t("hosted.expenses.drawer.receipts.refile.none")}
          </p>
        )}
        {others.map((e) => (
          <button
            key={e.id}
            type="button"
            role="menuitem"
            className="hp-menu-item press"
            onClick={() => onPick(e.id)}
          >
            <span className="hp-option-line">
              <bdi>{labelOf(e)}</bdi>
            </span>
            <span className="hp-option-sub">
              {formatDay(e.occurredOn, language)} ·{" "}
              <bdi>{formatDecimal(e.amount, e.currency, language)}</bdi>
            </span>
          </button>
        ))}
      </div>
    </>
  );
}

function labelOf(expense: Expense): string {
  return expense.title?.trim() || expense.vendor?.trim() || "—";
}

/** The refusal as one line: a closed month names it; a locked expense (bill payment, a submitter's approved row) says so. */
function refileErrorText(
  error: unknown,
  t: ReturnType<typeof useLanguage>["t"],
): string {
  const month = closedMonthOf(error);
  if (month)
    return t("hosted.expenses.drawer.receipts.refile.closed", { month });
  if (
    error instanceof ApiError &&
    (error.status === 403 || error.code === "CONFLICT")
  )
    return t("hosted.expenses.drawer.receipts.refile.locked");
  return t("hosted.expenses.drawer.receipts.refile.failed");
}
