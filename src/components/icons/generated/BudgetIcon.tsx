import type { IconProps } from './types';

export function BudgetIcon({ size = 16, className }: IconProps) {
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
    <path d={"M5.5 19V14M10 19V11M14.5 19V13M19 19V9.5"} data-part="columns" />
    <path d={"M4 5H5.5M8.8 5H10.3M13.6 5H15.1"} data-part="limit" />
    <circle cx={"19.6"} cy={"5"} r={"1.5"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
