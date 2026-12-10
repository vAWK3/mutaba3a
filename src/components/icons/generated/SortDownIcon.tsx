import type { IconProps } from './types';

export function SortDownIcon({ size = 16, className }: IconProps) {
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
    <path d={"M12 8.5v11.5M7 15l5 5 5-5"} data-part="arrow" />
    <circle cx={"12"} cy={"3.6"} r={"1.8"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
