import type { IconProps } from './types';

export function BudgetRtlIcon({ size = 16, className }: IconProps) {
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
    <path d={"M18.5 19V14M14 19V11M9.5 19V13M5 19V9.5"} data-part="columns" />
    <path d={"M20 5H18.5M15.2 5H13.7M10.4 5H8.9"} data-part="limit" />
    <circle cx={"4.4"} cy={"5"} r={"1.5"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
