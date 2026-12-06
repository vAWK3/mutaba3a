import { useLanguage } from "../../lib/i18n/core";
import {
  isReceiptEmailOff,
  useReceiptEmail,
} from "../data/receiptEmailQueries";
import { CopyField } from "./CopyField";

/**
 * MUT-1077: under "Nothing to review", on a paid plan, the address with Copy: the empty list is where a person
 * wonders how receipts arrive. Starter, a failed read and the feature off show nothing here.
 */
export function ReceiptEmailEmptyAddress() {
  const { t } = useLanguage();
  const state = useReceiptEmail();
  if (
    !state.data?.available ||
    (state.isError && isReceiptEmailOff(state.error))
  )
    return null;
  return (
    <CopyField
      label={t("hosted.emailIn.addressLabel")}
      value={state.data.address}
    />
  );
}
