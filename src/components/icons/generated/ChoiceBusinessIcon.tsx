import type { IconProps } from './types';

export function ChoiceBusinessIcon({ size = 16, className }: IconProps) {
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
    <path d={"M3.5 4h17l1.5 5H2z"} data-part="awning" />
    <path d={"M4 9v11h16V9"} data-part="shop" />
    <path d={"M10 20v-5h4v5"} data-part="door" />
    <circle cx={"17"} cy={"13"} r={"1.5"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
