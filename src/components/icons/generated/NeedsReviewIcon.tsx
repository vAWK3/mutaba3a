import type { IconProps } from './types';

export function NeedsReviewIcon({ size = 16, className }: IconProps) {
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
    <path d={"M3.5 7.5l2.25 2.25L10 5"} data-part="tick" />
    <path d={"M13.5 7.5h7M13.5 17h7"} data-part="rows" />
    <circle cx={"6.5"} cy={"17"} r={"2.2"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
