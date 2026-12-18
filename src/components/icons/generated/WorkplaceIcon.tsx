import type { IconProps } from './types';

export function WorkplaceIcon({ size = 16, className }: IconProps) {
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
    <path d={"M4.5 21V5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v16"} data-part="building" />
    <path d={"M2.5 21h19"} data-part="ground" />
    <path d={"M9.5 21v-4.5h5V21"} data-part="door" />
    <path d={"M8.5 8H10M8.5 12.5H10M14 12.5h1.5"} data-part="windows" />
    <circle cx={"15.2"} cy={"8"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
