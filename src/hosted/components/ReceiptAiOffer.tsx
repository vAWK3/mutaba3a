import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "../../components/ui/Button";
import { useLanguage } from "../../lib/i18n/core";
import { api, type ReceiptDetail } from "../api/client";
import {
  isAgreementRefusal,
  useReceiptAiAgreement,
} from "../consent/useReceiptAiAgreement";
import { invalidateReceipts } from "../data/receiptQueries";
import { setReceiptAiInMe } from "../data/receiptAi";
import { aiReadGap } from "../lib/receiptSuggestion";
import { useMe } from "../session/me";
import { useToast } from "./Toast";

/**
 * The review's one-line offer (MUT-1011, ux §3.1): shown only when the server says it may (`receiptAi.offer`: paid plan,
 * switch off, not answered under this consent version, not at the cap), OCR is done and left a gap the AI read would fill.
 * "Read" turns the setting on and reads this receipt first (the form keeps working while it reads, as for any reading).
 * "Not now" hides the offer on every device. Either answer collapses the line, in place. MUT-1253: "Read" asks the AI
 * reading agreement first unless already agreed (it names the processor, so the offer's old consent line went); the
 * agreement's own "Not now" leaves the offer as it was.
 */
export function ReceiptAiOffer({
  profileId,
  receipt,
}: {
  profileId: string;
  receipt: ReceiptDetail;
}) {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const state = useMe().receiptAi;
  const onError = () => showToast(t("hosted.receiptAi.saveFailed"));
  const agreement = useReceiptAiAgreement({ source: "prompt", onError });
  const read = useMutation({
    mutationFn: () => api.setReceiptAi({ on: true, readFirst: receipt.id }),
    onError: (error) =>
      isAgreementRefusal(error)
        ? agreement.refused(() => read.mutate())
        : onError(),
    // The receipt is asked for now: refetch it so its "reading" state shows and the poll starts.
    onSuccess: (answer) => {
      setReceiptAiInMe(queryClient, answer);
      invalidateReceipts(queryClient, profileId);
    },
  });
  const notNow = useMutation({
    mutationFn: () => api.dismissReceiptAiOffer(),
    onError,
    onSuccess: (answer) => setReceiptAiInMe(queryClient, answer),
  });
  if (
    !state?.offer ||
    receipt.reading === "pending" ||
    !aiReadGap(receipt.suggested)
  )
    return agreement.sheet;
  const busy = read.isPending || notNow.isPending;
  return (
    <div
      className="hp-receipt-ai-offer"
      role="group"
      aria-label={t("hosted.receiptAi.offer")}
    >
      <p className="hp-receipt-ai-offer-line">{t("hosted.receiptAi.offer")}</p>
      <div className="hp-receipt-ai-offer-actions">
        <Button
          size="sm"
          disabled={busy}
          onClick={() => agreement.request(() => read.mutate())}
        >
          {t("hosted.receiptAi.offerRead")}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => notNow.mutate()}
        >
          {t("hosted.receiptAi.offerNotNow")}
        </Button>
      </div>
      {agreement.sheet}
    </div>
  );
}
