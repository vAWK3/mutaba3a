import type { IconProps } from './types';

export function CarriedOverRtlIcon({ size = 16, className }: IconProps) {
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
    <path d={"M20 16V6a2 2 0 0 0 -2 -2h-8a3 3 0 0 0 -3 3v2"} data-part="earlier" />
    <path d={"M9.5 7l-2.5 2.5L4.5 7"} data-part="arrow" />
    <rect x={"3"} y={"12.5"} width={"10"} height={"8.5"} rx={"2"} data-part="page" />
    <circle cx={"8"} cy={"16.75"} r={"1.5"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
