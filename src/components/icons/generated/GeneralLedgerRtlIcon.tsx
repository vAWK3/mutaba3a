import type { IconProps } from './types';

export function GeneralLedgerRtlIcon({ size = 16, className }: IconProps) {
  return (
    <svg
    width={size}
    height={size}
    viewBox={"0 0 24 24"}
    fill={"none"}
    stroke={"currentColor"}
    strokeWidth={2}
    strokeLinecap={"round"}
    strokeLinejoin={"round"}
    className={className}
    >
    <path d={"M12 5.5L10 4H4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h6l2 1.5L14 19h6a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-6z"} data-part="cover" />
    <path d={"M12 5.5v15"} data-part="gutter" />
    <path d={"M15.7 9h2.6M15.7 14h2.6"} data-part="debit" />
    <path d={"M5.7 9h2.6"} data-part="credit" />
    <circle cx={"7"} cy={"14"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
